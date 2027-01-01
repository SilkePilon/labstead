import type { Connection } from '@labstead/protocol';
import type { Item, Json } from '@labstead/sdk';
import type { Sample } from '../../src/core.ts';
import { createItems } from '../../src/items/index.ts';
import { type FakeCore, fakeCore } from '../fake-core.ts';

interface Declared {
  name?: string;
  sees?: string[];
  details?: string[];
  provides?: string[];
  rank?: Record<string, number>;
  abilities?: Record<string, string[]>;
  actions?: { id: string; on?: string }[];
}
const nothing = { sees: [], details: [], provides: [], abilities: {}, actions: [] };
type Lists = Record<string, Record<string, Json | undefined>[]>;

export const createLab = (path = ':memory:') => {
  const connections = new Map<string, Connection>();
  const plugins = new Map<string, Declared>();
  const clock = { now: 1_800_000_000_000 };
  const core: FakeCore = fakeCore(path, {
    plugins: {
      connections: () => [...connections.values()],
      connection: (id: string) => connections.get(id),
      states: () => [...plugins.keys()].map((id) => ({ id, on: true })),
      loaded: (id: string) => {
        const { rank, ...entry } = plugins.get(id) ?? {};
        return { entry: { ...nothing, ...entry }, plugin: { rank } };
      },
    } as never,
  });
  const pages = new Map<string, (who: unknown) => unknown>();
  Object.assign(core.live, { page: (topic: string, read: never) => pages.set(topic, read), size: () => 0 });
  const events: { kind: string; set: Item[]; gone: string[] }[] = [];
  const samples: Sample[] = [];
  core.bus.on('items', (event) => events.push(event));
  core.bus.on('samples', ({ list }) => samples.push(...list));
  const items = createItems(core, { now: () => clock.now, grace: 45_000 });
  core.items = items;

  const lab = {
    ...{ core, items, clock, events, samples, pages, connections },
    plugin: (id: string, declared: Declared) => plugins.set(id, declared),
    connect(id: string, more: Partial<Connection> = {}) {
      const connection = { id, plugin: id.replace(/-.*$/, ''), name: id, state: 'connected', ...more } as Connection;
      connections.set(id, connection);
      if (!plugins.has(connection.plugin)) plugins.set(connection.plugin, {});
      core.bus.emit('connection', { connection });
      return connection;
    },
    forget(id: string) {
      const connection = connections.get(id)!;
      connections.delete(id);
      core.bus.emit('connection', { connection, gone: true });
    },
    give(connection: string, lists: Lists, how: { collector?: string; details?: boolean; final?: boolean } = {}) {
      if (!connections.has(connection)) lab.connect(connection);
      const { plugin } = connections.get(connection)!;
      const { collector = 'main', details = false, final } = how;
      return items.apply({ plugin, connection, collector, details, final, items: lists as never });
    },
    ids: (kind: string) =>
      items
        .all(kind)
        .map(({ id }) => id)
        .sort(),
    one: (kind: string, id: string) => items.one(kind, id) as unknown as Record<string, Json> & Item,
    later(ms: number) {
      clock.now += ms;
    },
  };
  return lab;
};

export const machine = (id: string, more: Record<string, Json> = {}) => ({
  ...{ id, name: id, state: 'online', type: 'physical', cpu: 5, memoryUsed: 1e9, memorySize: 8e9 },
  ...more,
});
export const app = (id: string, more: Record<string, Json> = {}) => ({ id, name: id, state: 'running', ...more });
export const part = (id: string, more: Record<string, Json> = {}) => ({
  ...{ id, name: id, state: 'running', type: 'container' },
  ...more,
});
