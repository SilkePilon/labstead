import { HostError, type RunChunk, type RunOptions, type Shell } from '@labstead/sdk';
import { type AnyLab, change, read } from '../api/client.ts';
import { pathOf, resources } from '../api/resources.ts';
import { localId, type PodTarget, podFor, runningPodFor, type Target } from '../target.ts';
import { exec, execRaw, execText, openShell, type Place } from './exec.ts';
import { loginOn, placeOn, runOn, SMALL_IMAGE } from './node.ts';
import { assign, quote } from './quote.ts';

const placeOf = ({ pod, container }: PodTarget): Place => ({ space: pod.space, pod: pod.name, container });
const noShell = () => new HostError('missing', 'This image has no shell. Add a debug container first');
const DEBUG = 'labstead-debug';

async function debugPlace(lab: AnyLab, place: Place): Promise<Place | undefined> {
  const { status } = await read(lab, resources.pods, place.space, place.pod);
  const running = (status?.ephemeralContainerStatuses ?? []).find(
    ({ name, state }: { name: string; state?: { running?: unknown } }) => name.startsWith(DEBUG) && state?.running,
  );
  return running ? { ...place, container: running.name } : undefined;
}

async function hasShell(lab: AnyLab, place: Place): Promise<boolean> {
  try {
    return (await exec(lab, place, ['sh', '-c', 'exit 0'])).code === 0;
  } catch (error) {
    if (error instanceof HostError && error.code === 'missing') return false;
    throw error;
  }
}

const login =
  'if command -v bash >/dev/null 2>&1; then exec bash; elif command -v ash >/dev/null 2>&1; then exec ash; else exec sh; fi';

export const terminal = {
  on: ['app', 'part', 'machine'],
  async open(lab: AnyLab, { item, cols, rows }: { item: Target; cols: number; rows: number }): Promise<Shell> {
    if (item.kind === 'machine') return openShell(lab, await placeOn(lab, localId(lab, item)), loginOn, cols, rows);
    const place = placeOf(await runningPodFor(lab, item));
    const debug = await debugPlace(lab, place);
    if (!debug && !(await hasShell(lab, place))) throw noShell();
    const start = debug ? 'cd /proc/1/root 2>/dev/null; exec sh' : login;
    return openShell(lab, debug ?? place, ['sh', '-c', `TERM=xterm-256color; export TERM; ${start}`], cols, rows);
  },
};

export const runner = {
  on: ['machine', 'part', 'app'],
  async *run(
    lab: AnyLab,
    { item, command, options }: { item: Target; command: string; options: RunOptions },
  ): AsyncGenerator<RunChunk> {
    if (item.kind === 'machine') yield* runOn(lab, localId(lab, item), command, options);
    else
      yield* execText(
        lab,
        placeOf(await runningPodFor(lab, item)),
        ['sh', '-c', `${assign(options?.env)}${command}`],
        options,
      );
  },
};

async function collect(
  lab: AnyLab,
  place: Place,
  command: string[],
): Promise<{ code: number; data: Uint8Array; err: string }> {
  const parts: Uint8Array[] = [];
  const decoder = new TextDecoder();
  let err = '';
  let code = 0;
  for await (const chunk of execRaw(lab, place, command)) {
    if ('code' in chunk) code = chunk.code;
    else if (chunk.channel === 'out') parts.push(chunk.data.slice());
    else err += decoder.decode(chunk.data, { stream: true });
  }
  const data = new Uint8Array(parts.reduce((size, part) => size + part.byteLength, 0));
  let at = 0;
  for (const part of parts) {
    data.set(part, at);
    at += part.byteLength;
  }
  return { code, data, err };
}

const fileProblem = (path: string, err: string) => {
  if (/no such file|nonexistent/i.test(err)) return new HostError('missing', `${path} does not exist`);
  if (/permission denied|read-only file system/i.test(err))
    return new HostError('denied', /read-only/i.test(err) ? `${path} is read only` : `No access to ${path}`);
  return new HostError('service', err.trim() || `${path} cannot be opened`);
};
const withShell = async <T>(work: Promise<T>): Promise<T> => {
  try {
    return await work;
  } catch (error) {
    if (error instanceof HostError && error.code === 'missing' && error.message.startsWith('The program'))
      throw new HostError('missing', 'This image has no shell, its files cannot be opened');
    throw error;
  }
};

const rooted = (path: string) => `/proc/1/root${path.startsWith('/') ? '' : '/'}${path}`;

export const files = {
  on: ['app', 'part', 'machine'],
  async read(lab: AnyLab, { item, path }: { item: Target; path: string }): Promise<Uint8Array> {
    const machine = item.kind === 'machine';
    const place = machine ? await placeOn(lab, localId(lab, item)) : placeOf(await runningPodFor(lab, item));
    const { code, data, err } = await withShell(collect(lab, place, ['cat', machine ? rooted(path) : path]));
    if (code !== 0) throw fileProblem(path, err);
    return data;
  },
  async write(lab: AnyLab, { item, path, data }: { item: Target; path: string; data: Uint8Array }): Promise<void> {
    const machine = item.kind === 'machine';
    const place = machine ? await placeOn(lab, localId(lab, item)) : placeOf(await runningPodFor(lab, item));
    const target = quote(machine ? rooted(path) : path);
    const command = `t=${target}.labstead; cat > "$t" && if [ -e ${target} ]; then cat "$t" > ${target} && rm -f "$t"; else mv "$t" ${target}; fi || { c=$?; rm -f "$t"; exit $c; }`;
    const { code, err } = await withShell(exec(lab, place, ['sh', '-c', command], { input: data }));
    if (code !== 0) throw fileProblem(path, err);
  },
};

export async function addDebug(lab: AnyLab, item: Target): Promise<string> {
  const target = await podFor(lab, item);
  const place = placeOf(target);
  if (await debugPlace(lab, place)) return 'A debug container already runs';
  const name = `${DEBUG}-${crypto.randomUUID().slice(0, 5)}`;
  const container = {
    name,
    image: SMALL_IMAGE,
    command: ['sh'],
    stdin: true,
    tty: true,
    targetContainerName: place.container,
  };
  await change(lab, pathOf(resources.pods, place.space, place.pod, 'ephemeralcontainers'), {
    spec: { ephemeralContainers: [container] },
  });
  lab.step('Debug container starting…');
  for (let turn = 0; turn < 60; turn++) {
    if (await debugPlace(lab, place)) return 'The debug container stays until the pod restarts';
    await lab.sleep(1000);
  }
  throw new HostError('timeout', 'The debug container does not start');
}
