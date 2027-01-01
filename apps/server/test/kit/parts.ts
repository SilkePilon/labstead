import type { Item, Kind } from '@labstead/sdk';
import type { Alerts, Core, Items, Logs, Plugins, SeriesStore, Tasks } from '../../src/core.ts';
import type { PartList } from '../../src/start.ts';

const missing = (name: string) => (): never => {
  throw new Error(`${name} is not part of this test`);
};
const without = <T extends object>(part: string, real: Partial<T>): T =>
  new Proxy(real, {
    get: (now, key) => (key in now || typeof key === 'symbol' ? Reflect.get(now, key) : missing(`${part}.${key}`)),
  }) as T;

export const itemOf = (kind: string, id: string, more: Partial<Item> = {}): Item =>
  ({ id, name: id, kind, from: [], seen: 1, ...more }) as Item;

export class TestItems {
  readonly kinds = new Map<string, Partial<Kind>>([
    ['app', {}],
    ['machine', {}],
    ['logError', { permission: 'logs' }],
    ['stream', { permission: ['requests', 'logs'] }],
  ]);
  readonly items = new Map<string, Item>();
  readonly core: Core;

  constructor(core: Core) {
    this.core = core;
    for (const kind of this.kinds.keys()) core.live.source(`items:${kind}`, () => this.of(kind));
  }
  of(kind: string) {
    return [...this.items.values()].filter((item) => item.kind === kind);
  }
  put(...items: Item[]) {
    for (const item of items) this.items.set(`${item.kind} ${item.id}`, item);
    for (const kind of new Set(items.map((item) => item.kind)))
      this.core.live.put(
        `items:${kind}`,
        items.filter((item) => item.kind === kind),
      );
  }
  part(): Items {
    return without<Items>('items', {
      kind: (id) => this.kinds.get(id) as Kind | undefined,
      all: ((kind: string) => this.of(kind)) as Items['all'],
      one: ((kind: string, id: string) => this.items.get(`${kind} ${id}`)) as Items['one'],
    });
  }
}
export const testParts = (seen: (items: TestItems) => void = () => {}): PartList => ({
  items: (core) => {
    const items = new TestItems(core);
    seen(items);
    return items.part();
  },
  plugins: () =>
    without<Plugins>('plugins', {
      catalog: () => [],
      states: () => [],
      connections: () => [],
      providers: () => [{ plugin: 'ntfy', connection: 'ntfy-1' }],
    }),
  tasks: () => without<Tasks>('tasks', { offers: () => [] }),
  series: () => without<SeriesStore>('series', {}),
  alerts: () => without<Alerts>('alerts', { pushKey: () => null }),
  logs: () => without<Logs>('logs', {}),
});
