import type { Documents, Me } from '@labstead/protocol';
import type { Core } from '../core.ts';
import { createSoon } from './soon.ts';
import type { Store } from './store.ts';

const WAIT_MS = 500;
const opening: ReadonlySet<string> = new Set(['waiting', 'connecting', 'connected']);

export const createSummary = (core: Core, store: Store) => {
  const read = (me?: Me): Documents['kinds'] => {
    const given = new Map<string, boolean>();
    for (const connection of core.plugins.connections()) {
      if (connection.state === 'off') continue;
      const entry = core.plugins.loaded(connection.plugin)?.entry;
      for (const kind of entry?.provides ?? [])
        given.set(
          kind,
          given.get(kind) === true || !opening.has(connection.state) || store.items.answered(connection.id, kind),
        );
    }
    return store.items.kinds().map(({ id }) => {
      const all = store.items.all(id);
      const count = me ? all.filter((item) => core.access.sees(me, item)).length : all.length;
      const state = all.length > 0 || given.get(id) ? 'ready' : given.has(id) ? 'waiting' : 'none';
      return { id, state, count };
    });
  };

  let before = '';
  core.live.page('kinds', ({ me }) => read(me));
  const changed = createSoon(WAIT_MS, () => {
    const now = JSON.stringify(read());
    if (now === before) return;
    before = now;
    core.live.again('kinds');
  });
  return { changed };
};
