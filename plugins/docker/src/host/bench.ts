import { toBytes } from '../engine/bytes.ts';
import { openExec, readCode } from '../engine/exec.ts';
import { frameLines, readFrames } from '../engine/frames.ts';
import type { AnyLab } from '../engine/types.ts';
import { composeImage } from '../product.ts';
import { type Bound, bindMounts, missingFolder } from './files.ts';
import { createHelper, type Ran, removeContainer } from './helper.ts';
import { anyImage, hasImage } from './images.ts';

const MINUTES = 5;
const SPARE_MS = 60_000;
const MOST = 3;

export interface Bench {
  id: string;
  runs: Promise<boolean>;
}
const benches = new Map<string, { until: number; made: Promise<Bench> }>();
const nameOf = (lab: AnyLab, bounds: Bound[]) => JSON.stringify([lab.connection.id, bounds]);

async function makeBench(lab: AnyLab, bounds: Bound[]): Promise<Bench> {
  const canRun = await hasImage(lab, composeImage);
  const id = await createHelper(lab, {
    use: 'bench',
    image: canRun ? composeImage : await anyImage(lab),
    entrypoint: canRun ? ['sleep', `${MINUTES * 60}`] : ['true'],
    cmd: [],
    minutes: MINUTES,
    host: { NetworkMode: 'none', UsernsMode: 'host', Mounts: bindMounts(bounds) },
  }).catch((error) => {
    throw missingFolder(error);
  });
  const runs = canRun
    ? lab.post(`/containers/${id}/start`, undefined, { timeout: '60s' }).then(
        () => true,
        () => false,
      )
    : Promise.resolve(false);
  return { id, runs };
}

function tidy(lab: AnyLab): void {
  const mine = [...benches].filter(([name]) => (JSON.parse(name) as string[])[0] === lab.connection.id);
  for (const [name, { made }] of mine.slice(0, Math.max(0, mine.length - MOST))) {
    benches.delete(name);
    void made.then(({ id }) => removeContainer(lab, id)).catch(() => {});
  }
}

export function dropBench(lab: AnyLab, bounds: Bound[]): void {
  benches.delete(nameOf(lab, bounds));
}

export async function openBench(lab: AnyLab, bounds: Bound[]): Promise<Bench> {
  const name = nameOf(lab, bounds);
  const known = benches.get(name);
  if (known && Date.now() < known.until) {
    const bench = await known.made.catch(() => undefined);
    if (bench) return bench;
    lab.signal.throwIfAborted();
  }
  const other = benches.get(name);
  if (other && other !== known) return other.made;
  const entry = { until: Date.now() + MINUTES * 60_000 - SPARE_MS, made: makeBench(lab, bounds) };
  benches.delete(name);
  benches.set(name, entry);
  entry.made.catch(() => benches.get(name) === entry && benches.delete(name));
  const bench = await entry.made;
  tidy(lab);
  return bench;
}

export async function runOnBench(
  lab: AnyLab,
  bounds: Bound[],
  command: string[],
  input: Uint8Array | string,
): Promise<Ran | undefined> {
  try {
    const { id, runs } = await openBench(lab, bounds);
    if (!(await runs)) return undefined;
    const exec = await openExec(lab, id, { Cmd: command });
    await exec.pipe.send(toBytes(input));
    await exec.pipe.end();
    const ran: Ran = { code: 0, out: '', err: '' };
    for await (const { error, text } of frameLines(readFrames(exec.pipe))) ran[error ? 'err' : 'out'] += `${text}\n`;
    return { ...ran, code: await readCode(lab, exec.id) };
  } catch {
    lab.signal.throwIfAborted();
    dropBench(lab, bounds);
    return undefined;
  }
}
