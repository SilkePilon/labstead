import type { Issue, Settings } from '@labstead/protocol';
import { type Item, type Kind, standardKinds } from '@labstead/sdk';
import { createBus } from '../src/bus.ts';
import type { Core, Drafted, Handlers, Log } from '../src/core.ts';
import { openDb } from '../src/db/index.ts';
import { firstSettings } from '../src/settings/defaults.ts';

const quiet: Log = { debug() {}, info() {}, warn() {}, error() {} };

export interface FakeCore extends Core {
  handlers: Handlers;
  put(kind: string, items: Record<string, unknown>[], gone?: string[]): void;
  applied: Drafted[];
  calls: { connection: string; path: string[]; args: unknown }[];
  answer(path: string, run: (args: never, connection: string) => unknown): void;
  puts: { topic: string; entries: { id: string }[]; gone?: string[] }[];
  issues: Issue[];
}

export const settings = (): Settings => {
  const first = firstSettings();
  return {
    ...first,
    units: { ...first.units, timeZone: 'Europe/Amsterdam' },
    alerts: { ...first.alerts, channels: [] },
  };
};

export const fakeCore = (path = ':memory:', more: Partial<Core> = {}): FakeCore => {
  const kinds = new Map<string, Kind>((Object.values(standardKinds) as Kind[]).map((kind) => [kind.id, kind]));
  const items = new Map<string, Map<string, Item>>();
  const answers = new Map<string, (args: never, connection: string) => unknown>();
  let now = settings();
  const core = {
    config: { url: null, offline: false, demo: null },
    log: () => quiet,
    db: openDb(path),
    secrets: { seal: (text: string) => `sealed:${text}`, open: (text: string) => text.slice(7) },
    settings: {
      get: () => now,
      save(patch: { limits?: object; alerts?: object }) {
        const before = now;
        now = { ...now, limits: { ...now.limits, ...patch.limits }, alerts: { ...now.alerts, ...patch.alerts } };
        core.bus.emit('settings', { settings: now, before });
        return now;
      },
      section() {},
    },
    access: {
      rule: () => 'allow',
      sees: () => true,
      seesKind: () => true,
      check() {},
      accounts: () => [],
      system: (name: string) => ({ id: name, name, kind: 'automation', level: 'automation', can: {}, apps: null }),
    },
    handlers: {} as Handlers,
    api: {
      handle(handlers: Handlers) {
        Object.assign(core.handlers, handlers);
      },
    },
    puts: [] as FakeCore['puts'],
    live: {
      put: (topic: string, entries: { id: string }[], gone?: string[]) => core.puts.push({ topic, entries, gone }),
      source() {},
      page() {},
      doc() {},
      filter() {},
      shape() {},
      again() {},
    },
    applied: [] as Drafted[],
    items: {
      kinds: () => [...kinds.values()],
      kind: (id: string) => kinds.get(id),
      all: (kind: string | Kind) => [...(items.get(typeof kind === 'string' ? kind : kind.id)?.values() ?? [])],
      one: (kind: string | Kind, id: string) => items.get(typeof kind === 'string' ? kind : kind.id)?.get(id),
      apply(drafted: Drafted) {
        core.applied.push(drafted);
        for (const [kind, list] of Object.entries(drafted.items)) core.put(kind, list as Record<string, unknown>[]);
        return { faults: [] };
      },
      drop() {},
      answered: () => true,
    },
    put(kind: string, list: Record<string, unknown>[], gone: string[] = []) {
      const all = items.get(kind) ?? new Map<string, Item>();
      items.set(kind, all);
      const set = list.map((item) => ({ name: item.id, from: [], seen: Date.now(), ...item, kind }) as unknown as Item);
      for (const item of set) all.set(item.id, item);
      for (const id of gone) all.delete(id);
      core.bus.emit('items', { kind, set, gone });
    },
    calls: [] as FakeCore['calls'],
    answer: (path: string, run: (args: never, connection: string) => unknown) => answers.set(path, run),
    plugins: {
      catalog: () => [],
      states: () => [],
      state: () => undefined,
      loaded: () => undefined,
      connections: () => [],
      connection: () => undefined,
      complain() {},
      providers: () => [],
      able: () => undefined,
      async call(connection: string, path: string[], args: unknown) {
        core.calls.push({ connection, path, args });
        return answers.get(path.join('.'))?.(args as never, connection);
      },
      async *stream(connection: string, path: string[], args: unknown) {
        core.calls.push({ connection, path, args });
        yield* (answers.get(path.join('.'))?.(args as never, connection) ?? []) as Iterable<unknown>;
      },
    },
    issues: [] as Issue[],
    tasks: {
      offer() {},
      offers: () => [],
      print() {},
      part() {},
      log: () => undefined,
      lastLines: () => [],
      seesLog: () => true,
    },
    ...more,
  } as unknown as FakeCore;
  core.bus = createBus(core);
  core.bus.on('issue', ({ issue }) => core.issues.push(issue));
  return core;
};
