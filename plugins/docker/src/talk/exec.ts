import type { RunChunk, RunOptions } from '@labstead/sdk';
import { findTarget, type Held } from '../act/find.ts';
import { toBytes } from '../engine/bytes.ts';
import { explain, said } from '../engine/errors.ts';
import { openExec, readCode } from '../engine/exec.ts';
import { readFrames } from '../engine/frames.ts';
import type { AnyLab } from '../engine/types.ts';
import watch from './watch.sh';

const markName = 'LABSTEAD_COMMAND';

export async function* runInside(
  lab: AnyLab,
  container: string,
  name: string,
  command: string,
  { input = '', env = {}, root = false }: RunOptions = {},
): AsyncGenerator<RunChunk> {
  const data = toBytes(input);
  const decoders = { out: new TextDecoder(), err: new TextDecoder() };
  const mark = crypto.randomUUID();
  const user = root ? { User: '0' } : {};
  try {
    const watcher = await openExec(lab, container, { Cmd: ['sh', '-c', watch, 'watch', mark], ...user });
    const { id, pipe } = await openExec(lab, container, {
      Cmd: ['sh', '-c', command],
      Env: [...Object.entries(env).map(([key, value]) => `${key}=${value}`), `${markName}=${mark}`],
      ...user,
    });
    const feed = async () => {
      if (data.byteLength > 0) await pipe.send(data);
      await pipe.end();
    };
    void feed().catch(() => {});
    for await (const { error, data: part } of readFrames(pipe))
      yield error
        ? { err: decoders.err.decode(part, { stream: true }) }
        : { out: decoders.out.decode(part, { stream: true }) };
    const code = await readCode(lab, id);
    await watcher.pipe.send('\n');
    await watcher.pipe.end();
    yield { code };
  } catch (error) {
    lab.signal.throwIfAborted();
    if (/is not running|container state improper/i.test(said(error)))
      throw new Error(`${name} does not run, so commands cannot run in it`, { cause: error });
    throw explain(error, `Command in ${name}`, 'CONTAINERS=1 and EXEC=1');
  }
}

export async function* runInPart(
  lab: AnyLab,
  { item, command, options }: { item: Held; command: string; options?: RunOptions },
): AsyncGenerator<RunChunk> {
  const { main } = await findTarget(lab, item);
  yield* runInside(lab, main.seen.Id, main.name, command, options);
}
