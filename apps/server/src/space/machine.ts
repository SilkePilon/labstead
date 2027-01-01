import { randomBytes } from 'node:crypto';
import type { Item, Json, machine as machineKind, RunChunk } from '@labstead/sdk';
import type { Actor, Core } from '../core.ts';
import { Problem } from '../problem.ts';
import { command, scriptFor } from './script/index.ts';
import { type Row, readLine } from './script/read.ts';

export type Machine = Item<typeof machineKind>;
export interface Hands {
  machines(): Machine[];
  run(
    machine: string,
    part: Parameters<typeof scriptFor>[0],
    values: Record<string, string | number>,
    actor: Actor,
    seconds: number,
  ): AsyncIterable<Row>;
}

const LONGEST_LINE = 1 << 16;

export async function* linesOf(chunks: AsyncIterable<RunChunk>): AsyncIterable<string | { code: number; err: string }> {
  let rest = '';
  let err = '';
  let code = 0;
  for await (const chunk of chunks) {
    if ('err' in chunk) err = (err + chunk.err).slice(-2000);
    else if ('code' in chunk) code = chunk.code;
    else {
      const lines = (rest + chunk.out).split('\n');
      rest = lines.pop()!.slice(0, LONGEST_LINE);
      yield* lines;
    }
  }
  if (rest) yield rest;
  yield { code, err: err.trim() };
}

export const createHands = (core: Core): Hands => ({
  machines: () =>
    core.items
      .all<typeof machineKind>('machine')
      .filter((one) => one.state === 'online' && core.plugins.able('machine', one.id, 'run')),
  async *run(machine, part, values, actor, seconds) {
    const source = core.plugins.able('machine', machine, 'run');
    const item = core.items.one('machine', machine);
    if (!source || !item) throw new Problem(409, 'runner', `Commands cannot run on ${item?.name ?? machine}`);
    const token = randomBytes(9).toString('hex');
    const chunks = core.plugins.stream<RunChunk>(
      source.connection,
      ['runner', 'run'],
      {
        item,
        command,
        options: { input: scriptFor(part, token, values), timeout: `${seconds + 60}s`, root: true },
      } as unknown as Json,
      actor,
    );
    let ended = false;
    for await (const line of linesOf(chunks)) {
      if (typeof line !== 'string') {
        if (!ended)
          throw new Problem(
            502,
            'runner',
            `The script stopped on ${item.name} with code ${line.code}${line.err ? `: ${line.err.split('\n').at(-1)}` : ''}`,
          );
        continue;
      }
      const row = readLine(line, token);
      if (row?.row === 'end') ended = true;
      if (row) yield row;
    }
  },
});
