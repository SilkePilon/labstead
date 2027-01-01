import { explain, isMissing } from '../engine/errors.ts';
import { type Frame, rawFrames, readFrames } from '../engine/frames.ts';
import type { AnyLab, HostConfig, Inspect, Summary } from '../engine/types.ts';
import { helperLabel, prefix, product } from '../product.ts';

export interface HelperPlan {
  use: string;
  image: string;
  cmd: string[];
  entrypoint?: string[];
  env?: string[];
  folder?: string;
  host?: HostConfig;
  stdin?: boolean;
  tty?: boolean;
  minutes?: number;
  hold?: boolean;
}

const untilLabel = `${prefix}.until`;

export const helperLabels = (use: string, minutes: number): Record<string, string> => ({
  [helperLabel]: use,
  [untilLabel]: `${Date.now() + minutes * 60_000}`,
  'com.centurylinklabs.watchtower.enable': 'false',
  'org.opencontainers.image.title': `${product} helper`,
});

export async function createHelper(lab: AnyLab, plan: HelperPlan): Promise<string> {
  const { use, image, cmd, entrypoint, env, folder, host = {}, stdin = false, tty = false, minutes = 60 } = plan;
  const body = {
    Image: image,
    Cmd: cmd,
    ...(entrypoint ? { Entrypoint: entrypoint } : {}),
    Env: env ?? [],
    User: '0',
    WorkingDir: folder ?? '/',
    Labels: helperLabels(use, minutes),
    Healthcheck: { Test: ['NONE'] },
    OpenStdin: stdin,
    StdinOnce: stdin,
    AttachStdin: stdin,
    AttachStdout: true,
    AttachStderr: true,
    Tty: tty,
    HostConfig: { LogConfig: { Type: 'json-file' }, RestartPolicy: { Name: 'no' }, ...host },
  };
  const name = `${prefix}-${use}-${crypto.randomUUID().slice(0, 8)}`;
  const { Id } = await lab.post<{ Id: string }>('/containers/create', body, { query: { name } });
  return Id;
}

export async function removeContainer(lab: AnyLab, id: string, volumes = true): Promise<void> {
  try {
    await lab.delete(`/containers/${id}`, { query: { force: true, v: volumes }, ok: [409] });
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

export async function openHelper(lab: AnyLab, id: string, { stdin = false } = {}) {
  const pipe = await lab.upgrade(`/containers/${id}/attach`, {
    method: 'POST',
    query: { stream: true, stdout: true, stderr: true, stdin },
  });
  try {
    await lab.post(`/containers/${id}/start`, undefined, { timeout: '60s' });
  } catch (error) {
    pipe.close();
    throw error;
  }
  return pipe;
}

export type HelperChunk = Frame | { code: number };

export async function* runHelper(
  lab: AnyLab,
  plan: HelperPlan,
  input?: string | Uint8Array,
): AsyncGenerator<HelperChunk> {
  const stdin = input !== undefined;
  const id = await createHelper(lab, { ...plan, stdin });
  try {
    const pipe = await openHelper(lab, id, { stdin });
    if (stdin && input.length > 0) await pipe.send(input);
    if (stdin && !plan.hold) await pipe.end();
    yield* plan.tty ? rawFrames(pipe) : readFrames(pipe);
    const { State } = await lab.get<Inspect>(`/containers/${id}/json`);
    if (State.Running) await lab.post(`/containers/${id}/wait`, undefined, { timeout: '30s' });
    const { State: ended } = State.Running ? await lab.get<Inspect>(`/containers/${id}/json`) : { State };
    yield { code: ended.ExitCode };
  } finally {
    if (!lab.signal.aborted) await removeContainer(lab, id);
  }
}

export interface Ran {
  code: number;
  out: string;
  err: string;
}

export async function askHelper(
  lab: AnyLab,
  plan: HelperPlan,
  input?: string | Uint8Array,
  onLine?: (text: string) => void,
): Promise<Ran> {
  const ran: Ran = { code: 0, out: '', err: '' };
  const rest = { out: '', err: '' };
  const decoders = { out: new TextDecoder(), err: new TextDecoder() };
  try {
    for await (const chunk of runHelper(lab, plan, input)) {
      if ('code' in chunk) ran.code = chunk.code;
      else {
        const side = chunk.error ? 'err' : 'out';
        const text = decoders[side].decode(chunk.data, { stream: true });
        ran[side] += text;
        if (onLine) {
          const lines = (rest[side] + text).split('\n');
          rest[side] = lines.pop()!;
          for (const line of lines) onLine(line);
        }
      }
    }
    for (const line of Object.values(rest)) if (line) onLine?.(line);
  } catch (error) {
    throw explain(error, 'Helper container');
  }
  return ran;
}

export async function sweepHelpers(lab: AnyLab, list: Summary[]): Promise<void> {
  const late = list.filter(({ Labels, State, Created }) => {
    const until = Number(Labels?.[untilLabel] ?? 0);
    const made = typeof Created === 'number' ? Created * 1000 : Date.parse(Created);
    return until > 0 && (Date.now() > until || (State !== 'running' && Date.now() - made > 300_000));
  });
  for (const { Id } of late) await removeContainer(lab, Id).catch(() => {});
}
