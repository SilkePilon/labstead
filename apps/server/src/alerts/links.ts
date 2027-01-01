import type { Connection } from '@labstead/protocol';
import type { Item } from '@labstead/sdk';
import type { Core } from '../core.ts';
import { product } from '../product.ts';
import type { Draft } from './book.ts';
import { MINUTE } from './time.ts';

export const LINK_RULE = 'connection.failed';
export const SEND_RULE = 'channel.failed';
const LONG_ENOUGH = 2 * MINUTE;
const broken = (state: Connection['state']) => state === 'failed' || state === 'refused';

export const linkName = (core: Core, { plugin, name }: Connection) => {
  const own = core.plugins.loaded(plugin)?.entry.name ?? plugin;
  return name && name !== own ? `${own} on ${name}` : own;
};

export const createLinks = (core: Core) => {
  const lost = new Map<string, number>();
  const carries = (id: string) =>
    ['machine', 'platform'].some((kind) =>
      core.items.all(kind).some(({ from }) => from.every(({ connection }) => connection === id)),
    );
  const draftOf = (connection: Connection, since: number): Draft => {
    const { fault } = connection;
    return {
      ...{
        rule: LINK_RULE,
        kind: 'connection',
        on: connection.id,
        since,
        tone: carries(connection.id) ? 'bad' : 'look',
      },
      title: `${linkName(core, connection)} is not connected`,
      ...(fault && { why: fault.charAt(0).toUpperCase() + fault.slice(1) }),
      ...(connection.app && { app: connection.app }),
    };
  };
  return {
    isLost(item: Item): boolean {
      const shown =
        item.from.every(({ plugin }) => plugin === product.id) && item.app ? core.items.one('app', item.app) : item;
      const from = (shown?.from ?? []).filter(({ plugin }) => plugin !== product.id);
      return from.length > 0 && from.every(({ connection }) => lost.has(connection));
    },
    check(open: (draft: Draft) => void, end: (id: string, quietly: boolean) => void, known: string[]) {
      const now = Date.now();
      const all = new Map(core.plugins.connections().map((connection) => [connection.id, connection]));
      for (const id of new Set([...lost.keys(), ...known])) {
        const state = all.get(id)?.state;
        if (state !== undefined && state !== 'connected' && state !== 'off') continue;
        lost.delete(id);
        end(id, state !== 'connected');
      }
      for (const connection of all.values()) {
        const parent = connection.of && all.get(connection.of);
        if (!broken(connection.state) || (parent && broken(parent.state))) continue;
        const since = lost.get(connection.id) ?? now;
        lost.set(connection.id, since);
        if (now - since < LONG_ENOUGH || core.plugins.state(connection.plugin)?.alerts === false) continue;
        open(draftOf(connection, since));
      }
    },
  };
};
export type Links = ReturnType<typeof createLinks>;
