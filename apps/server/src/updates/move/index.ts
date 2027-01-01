import type { Me } from '@labstead/protocol';
import type { Json, RunChunk, Variable } from '@labstead/sdk';
import type { Actor, Core } from '../../core.ts';
import { engineOf } from '../engines.ts';
import type { RunningImage } from '../types.ts';
import { parseTag } from '../versions/tag.ts';
import { type Ask, Halt, type Hands, type Said } from './hands.ts';
import * as maria from './maria.ts';
import * as postgres from './postgres.ts';

export type MoveKind = 'postgres' | 'maria';
export interface MovePlan {
  kind: MoveKind;
  part: string;
  size: number;
  needed: number;
  free: number;
  obstacle?: string;
}
export interface Moving {
  kind: MoveKind;
  part: string;
  image: string;
  to: number[];
  folder?: string;
  tables?: string[];
  counted?: { databases: number; tables: number; rows: number };
}

const NAME = 'update';
const numbersOf = (tag: string) => {
  const parsed = parseTag(tag);
  return parsed.kind === 'version' ? parsed.numbers : [];
};

export const moveKindOf = (image: RunningImage | undefined, from: string, to: string): MoveKind | undefined => {
  const engine = image && engineOf(image.ref);
  if (!engine) return undefined;
  const [before, after] = [numbersOf(from), numbersOf(to)];
  if (!before.length || !after.length) return undefined;
  if (engine.id === 'postgres') return before[0] === after[0] ? undefined : 'postgres';
  if (engine.id !== 'mariadb' && engine.id !== 'mysql') return undefined;
  return before[0] === after[0] && before[1] === after[1] ? undefined : 'maria';
};

export const createMover = (core: Core) => {
  const handsOf = (part: string, actor: Actor): Hands => {
    const source = (ability: 'run' | 'beside') => {
      const found = core.plugins.able('part', part, ability);
      const item = found && core.items.view('part', part, found.connection);
      if (!found || !item)
        throw new Halt(
          ability === 'run'
            ? 'Commands cannot run in this container from here'
            : 'This platform cannot start a second container beside this one',
        );
      return { connection: found.connection, item };
    };
    const ask = async (
      ability: 'run' | 'beside',
      path: string[],
      command: string,
      { env, input, minutes = 10, line }: Ask = {},
    ): Promise<Said> => {
      const { connection, item } = source(ability);
      const options = { ...(env && { env }), ...(input !== undefined && { input }), timeout: `${minutes}m` };
      const args = { item, command, options, ...(ability === 'beside' && { name: NAME }) } as unknown as Json;
      const said: Said = { code: 0, out: '', err: '' };
      for await (const chunk of core.plugins.stream<RunChunk>(connection, path, args, actor)) {
        if ('out' in chunk) {
          said.out += chunk.out;
          line?.(chunk.out);
        } else if ('err' in chunk) said.err = (said.err + chunk.err).slice(-20_000);
        else said.code = chunk.code;
      }
      if (actor.task && said.err) core.tasks.print(actor.task, said.err);
      return said;
    };
    return {
      inside: (command, options) => ask('run', ['runner', 'run'], command, options),
      beside: (command, options) => ask('beside', ['beside', 'run'], command, options),
      open(image) {
        const { connection, item } = source('beside');
        return core.plugins.call<{ host: string }>(
          connection,
          ['beside', 'start'],
          { item, name: NAME, image } as unknown as Json,
          actor,
          { timeoutMs: 30 * 60_000 },
        );
      },
      async close() {
        const { connection, item } = source('beside');
        await core.plugins.call(connection, ['beside', 'stop'], { item, name: NAME } as unknown as Json, actor, {
          timeoutMs: 120_000,
        });
      },
    };
  };

  return {
    handsOf,
    async plan(kind: MoveKind, part: string, to: string, me: Me): Promise<MovePlan> {
      const plan: MovePlan = { kind, part, size: 0, needed: 0, free: 0 };
      try {
        if (kind === 'postgres' && !core.plugins.able('part', part, 'beside'))
          throw new Halt('This platform cannot start a second container beside this one');
        const hands = handsOf(part, { me });
        if (kind === 'postgres') {
          const facts = await postgres.lookInside(hands);
          const size = postgres.sizeOf(facts);
          const obstacle = postgres.obstacleOf(facts);
          return { ...plan, size, needed: postgres.roomFor(facts), free: facts.free, ...(obstacle && { obstacle }) };
        }
        const facts = await maria.lookInside(hands);
        const obstacle = maria.obstacleOf(facts, numbersOf(to));
        return { ...plan, size: facts.size, free: facts.free, ...(obstacle && { obstacle }) };
      } catch (fault) {
        if (fault instanceof Halt) return { ...plan, obstacle: fault.message };
        throw fault;
      }
    },
    async before(move: Moving, actor: Actor, step: (text: string, done?: number) => void): Promise<Variable[]> {
      const hands = handsOf(move.part, actor);
      if (move.kind === 'maria') {
        step('Checking the database…');
        const facts = await maria.lookInside(hands);
        const obstacle = maria.obstacleOf(facts, move.to);
        if (obstacle) throw new Halt(obstacle);
        move.tables = facts.tables;
        step('Writing everything to disk…');
        await maria.settle(hands);
        return facts.maria ? [{ name: 'MARIADB_AUTO_UPGRADE', value: '1' }] : [];
      }
      const { folder, databases, tables, rows } = await postgres.copyPostgres(hands, move.image, move.to[0]!, { step });
      move.folder = folder;
      move.counted = { databases, tables, rows };
      return [{ name: 'PGDATA', value: folder }];
    },
    async after(move: Moving, actor: Actor): Promise<string> {
      const hands = handsOf(move.part, actor);
      if (move.kind === 'postgres') {
        await postgres.confirm(hands, move.to[0]!, move.folder!);
        return `${move.counted!.rows.toLocaleString('en-US')} rows match`;
      }
      const tables = await maria.confirm(hands, move.tables ?? [], move.to);
      return `${tables} ${tables === 1 ? 'table' : 'tables'} checked`;
    },
    async release(move: Moving, actor: Actor) {
      const hands = handsOf(move.part, actor);
      await (move.kind === 'postgres' ? postgres.reopen(hands) : maria.release(hands));
    },
    async clean(move: Moving, actor: Actor) {
      const hands = handsOf(move.part, actor);
      if (move.kind === 'postgres') await hands.close().catch(() => undefined);
    },
  };
};
export type Mover = ReturnType<typeof createMover>;
