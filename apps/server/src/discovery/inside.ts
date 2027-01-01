import type { Ability, Inside, Item, Json, RunChunk } from '@labstead/sdk';
import type { Actor, Core } from '../core.ts';
import { Problem } from '../problem.ts';

const MOST_BYTES = 60 * 2 ** 20;
const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;
const asJson = (value: unknown) => value as Json;

export const createInside = (core: Core) => {
  const able = (item: Item, ability: Ability) => core.plugins.able(item.kind, item.id, ability);

  async function run(connection: string, item: Item, command: string, actor: Actor): Promise<string> {
    let out = '';
    for await (const chunk of core.plugins.stream<RunChunk>(
      connection,
      ['runner', 'run'],
      asJson({ item, command, options: {} }),
      actor,
    )) {
      if ('code' in chunk && chunk.code !== 0)
        throw new Problem(502, 'command', `The command ended with ${chunk.code}`);
      if ('out' in chunk) out += chunk.out;
      if (out.length > MOST_BYTES * 1.4) throw new Problem(413, 'size', 'This file is too large');
    }
    return out;
  }
  return {
    canRun: (item: Item) => able(item, 'run') !== undefined,
    canLook: (item: Item) => able(item, 'inspect') !== undefined,
    canRead: (item: Item) => able(item, 'files') !== undefined || able(item, 'run') !== undefined,
    async look(item: Item, actor: Actor): Promise<Required<Inside>> {
      const source = able(item, 'inspect');
      const seen =
        source && (await core.plugins.call<Json>(source.connection, ['inspect', 'read'], asJson({ item }), actor));
      const { variables = {}, labels = {} } = (seen ?? {}) as Inside;
      return { variables, labels };
    },
    async file(item: Item, path: string, actor: Actor): Promise<Uint8Array> {
      const files = able(item, 'files');
      if (files)
        return core.plugins.call(files.connection, ['files', 'read'], asJson({ item, path }), actor, {
          timeoutMs: 60_000,
        }) as never;
      const runner = able(item, 'run');
      if (!runner) throw new Problem(409, 'closed', `The files of ${item.name} cannot be read`);
      return Buffer.from(await run(runner.connection, item, `base64 < ${quote(path)}`, actor), 'base64');
    },
  };
};
export type InsideReader = ReturnType<typeof createInside>;
