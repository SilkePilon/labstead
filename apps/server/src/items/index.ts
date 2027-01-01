import type { Names } from '@labstead/protocol';
import { standardKinds } from '@labstead/sdk';
import type { Core, Items, Module } from '../core.ts';
import { namesSection } from './file.ts';
import { itemHandlers } from './handlers.ts';
import { createSoon } from './soon.ts';
import { createStore, type StoreOptions } from './store.ts';
import { createSummary } from './summary.ts';

const FLUSH_MS = 200;
const SWEEP_MS = 5_000;
const PRUNE_MS = 3_600_000;

export const createItems = (core: Core, options: StoreOptions = {}): Items & { module: Module } => {
  const store = createStore(
    core,
    {
      items(kind, set, gone) {
        core.live.put(`items:${kind}`, set, gone);
        core.bus.emit('items', { kind, set, gone });
        summary.changed();
      },
      samples: (time, list) => core.bus.emit('samples', { time, list }),
    },
    options,
  );
  const { items } = store;
  const summary = createSummary(core, store);

  const later = createSoon(FLUSH_MS, () => items.flush());
  const changing = new Set<keyof Items>(['apply', 'drop', 'rename', 'dress', 'join', 'split', 'learn']);
  for (const name of changing) {
    const run = items[name] as (...args: unknown[]) => unknown;
    Object.assign(items, {
      [name]: (...args: unknown[]) => {
        const result = run(...args);
        later();
        return result;
      },
    });
  }

  const publish = (kind: string) => core.live.source(`items:${kind}`, () => items.all(kind));
  const learn = items.learn;
  items.learn = (kinds, owner) => {
    const before = new Set(items.kinds().map(({ id }) => id));
    learn(kinds, owner);
    for (const { id } of kinds) if (!before.has(id)) publish(id);
    summary.changed();
  };
  items.learn(Object.values(standardKinds), 'labstead');
  store.load();

  core.live.source('names', () => store.own() as Names[]);
  const tellName = (kind: string, id: string) => {
    const entry = store.ownOf(kind, id) as Names;
    const empty = entry.name === undefined && entry.logo === undefined && !entry.hidden;
    core.live.put('names', empty ? [] : [entry], empty ? [entry.id] : []);
  };
  core.api.handle(itemHandlers(core, store, tellName));
  core.settings.section(namesSection(store, tellName));
  core.bus.on('connection', ({ connection, gone }) => {
    store.hear(connection, gone === true);
    if (gone || connection.state === 'off') items.drop(connection.id);
    summary.changed();
    later();
  });
  core.bus.on('plugin', () => summary.changed());

  const timers = [
    setInterval(() => {
      store.sweep();
      later();
    }, SWEEP_MS).unref(),
    setInterval(() => {
      store.prune();
      later();
    }, PRUNE_MS).unref(),
  ];
  const module: Module = {
    name: 'items',
    stop() {
      for (const timer of timers) clearInterval(timer);
      later.stop();
      summary.changed.stop();
      items.flush();
    },
  };
  return Object.assign(items, { module });
};
