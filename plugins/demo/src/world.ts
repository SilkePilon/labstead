import type { Item, Lab } from '@labstead/sdk';
import { cluster } from './homes/cluster.ts';
import { home } from './homes/home.ts';
import type { AppSpec, HomeSpec, MachineSpec } from './homes/types.ts';
import { Store } from './store.ts';
import { shiftClock } from './time.ts';

export const MB = 1e6;
export const GB = 1e9;
export const MIB = 2 ** 20;
export const GIB = 2 ** 30;

const homes: Record<string, HomeSpec> = { home, cluster };
const store = new Store();

export class World {
  readonly home: HomeSpec;
  readonly store: Store;
  readonly time: number;
  #known: { version: number; list: AppSpec[]; byId: Map<string, AppSpec> } | undefined;

  constructor(spec: HomeSpec, changes: Store, time: number) {
    this.home = spec;
    this.store = changes;
    this.time = time;
  }

  get isCluster(): boolean {
    return this.home.id === 'cluster';
  }
  get apps(): AppSpec[] {
    const { version } = this.store;
    if (this.#known?.version !== version) {
      const list = this.#readApps();
      this.#known = { version, list, byId: new Map(list.map((app) => [app.id, app])) };
    }
    return this.#known.list;
  }

  #readApps(): AppSpec[] {
    const added = this.store.list<AppSpec | null>('added:').flatMap(([, { value }]) => (value ? [value] : []));
    return [...this.home.apps, ...added].filter(({ id }) => !this.store.has(`gone:app:${id}`));
  }

  app(id: string): AppSpec {
    const found = this.apps && this.#known?.byId.get(id);
    if (!found) throw new Error(`There is no app ${id}`);
    return found;
  }
  machine(id: string): MachineSpec {
    const found = this.home.machines.find((machine) => machine.id === id);
    if (!found) throw new Error(`There is no machine ${id}`);
    return found;
  }
  is(kind: string, id: string): boolean {
    return this.store.has(`gone:${kind}:${id}`);
  }
}

export type DemoLab = Lab<{ home?: string }, never, { shift?: number; speed?: number }>;

export async function openWorld(lab: DemoLab): Promise<World> {
  await store.load(lab);
  shiftClock(Number(lab.settings.shift ?? 0));
  return new World(homes[String(lab.config.home)] ?? home, store, Date.now());
}

export const idOf = (lab: DemoLab, item: Pick<Item, 'id' | 'from'>): string =>
  item.from?.find(({ connection }) => connection === lab.connection.id)?.id ?? item.id;
