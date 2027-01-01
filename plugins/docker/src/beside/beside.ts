import type { RunChunk, RunOptions } from '@labstead/sdk';
import { findTarget, type Held, inspectNow, ownId } from '../act/find.ts';
import { lastLines } from '../act/wait.ts';
import { explain } from '../engine/errors.ts';
import type { AnyLab } from '../engine/types.ts';
import { helperLabels, removeContainer } from '../host/helper.ts';
import { prefix } from '../product.ts';
import { pullAll } from '../setup/pull.ts';
import { imageOf } from '../setup/read.ts';
import { runInside } from '../talk/exec.ts';
import { neighbourOf } from './config.ts';

interface Named {
  item: Held;
  name: string;
}

const HOURS = 12;
const wait = `trap 'exit 0' TERM INT; sleep ${HOURS * 3600} & wait`;

const safe = (text: string) => text.replace(/[^A-Za-z0-9_.-]+/g, '-');
const containerOf = (lab: AnyLab, { item, name }: Named) => `${prefix}-beside-${safe(ownId(lab, item))}-${safe(name)}`;

export async function startBeside(
  lab: AnyLab,
  { item, name, image }: Named & { image: string },
): Promise<{ host: string }> {
  const { main, view } = await findTarget(lab, item);
  const container = containerOf(lab, { item, name });
  const details = await inspectNow(lab, main.seen.Id);
  if (!details) throw new Error(`${main.name} does not exist anymore`);
  const { env, host, networks, address } = neighbourOf(details, await imageOf(lab, details.Image));
  if (!address) throw new Error(`${main.name} does not run, so nothing can start beside it`);
  await pullAll(lab, [{ image }], view.units);
  await removeContainer(lab, container);
  const [first, ...later] = networks;
  const body = {
    Image: image,
    Entrypoint: ['sh', '-c', wait],
    Cmd: [],
    Env: env,
    Labels: helperLabels('beside', HOURS * 60),
    Healthcheck: { Test: ['NONE'] },
    HostConfig: { ...host, AutoRemove: true, RestartPolicy: { Name: 'no' }, LogConfig: { Type: 'json-file' } },
    ...(first ? { NetworkingConfig: { EndpointsConfig: Object.fromEntries([first]) } } : {}),
  };
  let id: string | undefined;
  try {
    id = (await lab.post<{ Id: string }>('/containers/create', body, { query: { name: container } })).Id;
    for (const [network] of later)
      await lab.post(`/networks/${encodeURIComponent(network)}/connect`, { Container: id });
    await lab.post(`/containers/${id}/start`, undefined, { timeout: '60s' });
    await lab.sleep(300);
    const started = await inspectNow(lab, id);
    if (!started?.State.Running) {
      const words = await lastLines(lab, id).catch(() => '');
      throw new Error(`it does not stay running${words ? `. Last lines: ${words}` : ''}`);
    }
  } catch (error) {
    lab.signal.throwIfAborted();
    if (id) await removeContainer(lab, id);
    throw explain(error, `${image} beside ${main.name}`);
  }
  return { host: address };
}

export async function* runBeside(
  lab: AnyLab,
  { command, options, ...named }: Named & { command: string; options?: RunOptions },
): AsyncGenerator<RunChunk> {
  const container = containerOf(lab, named);
  if (!(await inspectNow(lab, container)))
    throw new Error(`There is no container "${named.name}" beside ${named.item.name}`);
  yield* runInside(lab, container, `The container beside ${named.item.name}`, command, options);
}

export const stopBeside = (lab: AnyLab, named: Named): Promise<void> => removeContainer(lab, containerOf(lab, named));
