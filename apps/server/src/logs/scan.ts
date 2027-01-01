import { isContinued } from '@labstead/protocol/reading';
import type { Core } from '../core.ts';
import { product } from '../product.ts';
import { isTrouble, markOf, sampleOf, titleOf } from './group.ts';
import type { Row, Told } from './line.ts';
import { type Read, sourcesOf } from './read.ts';

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const FIRST_LOOK = 10 * MINUTE;
const LINES = 2000;
const LONGEST = 20_000;
const AT_ONCE = 3;
const PER_APP = 50;
const MOST = 500;
const KEEP = 7 * DAY;
const SAVE_EVERY = 5 * MINUTE;
const NO_LOGS = 15 * MINUTE;
const PAUSE_EVERY = 250;

interface Group {
  id: string;
  app: string;
  name: string;
  sample: string;
  count: number;
  first: number;
  last: number;
}
export const migrations = [
  {
    id: 'logs-1',
    sql: `
      CREATE TABLE logs_errors (
        id TEXT PRIMARY KEY, app TEXT NOT NULL, name TEXT NOT NULL, sample TEXT NOT NULL,
        count INTEGER NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE TABLE logs_ignored (id TEXT PRIMARY KEY, app TEXT NOT NULL, name TEXT NOT NULL, time INTEGER NOT NULL) WITHOUT ROWID;
    `,
  },
];

const isLoose = ({ text, fields }: Row & Told) => !fields && (isContinued(text) || text.startsWith('Traceback ('));

export const createScan = (core: Core, read: Read) => {
  const log = core.log('logs');
  const groups = new Map(core.db.all<Group>('SELECT * FROM logs_errors').map((group) => [group.id, group]));
  const ignored = new Set(core.db.all<{ id: string }>('SELECT id FROM logs_ignored').map(({ id }) => id));
  const cursors = new Map<string, number>();
  const resting = new Map<string, number>();
  const unsaved = new Set<string>();
  let removed: string[] = [];
  let changed = true;
  let shown = 0;
  let saved = Date.now();
  let busy = false;

  for (const { app, last } of groups.values()) cursors.set(app, Math.max(cursors.get(app) ?? 0, last));

  const drop = (id: string) => {
    if (!groups.delete(id)) return;
    unsaved.delete(id);
    removed.push(id);
    changed = true;
  };
  const makeRoom = (app: string) => {
    const own = [...groups.values()].filter((group) => group.app === app);
    const full = own.length >= PER_APP ? own : groups.size >= MOST ? [...groups.values()] : [];
    if (full.length) drop(full.reduce((a, b) => (b.last < a.last ? b : a)).id);
  };
  const note = (app: string, row: Row & Told) => {
    const name = titleOf(row);
    const id = markOf(app, name);
    if (ignored.has(id)) return;
    const known = groups.get(id);
    if (known) {
      known.count++;
      known.last = Math.max(known.last, row.time);
      known.sample = sampleOf(row.text);
    } else {
      makeRoom(app);
      groups.set(id, { id, app, name, sample: sampleOf(row.text), count: 1, first: row.time, last: row.time });
    }
    unsaved.add(id);
    changed = true;
  };
  const scanApp = async (app: string) => {
    const now = Date.now();
    const cursor = Math.max(cursors.get(app) ?? 0, now - FIRST_LOOK);
    const stop = AbortSignal.timeout(LONGEST);
    let newest = cursor;
    let count = 0;
    try {
      const rows = read(
        'app',
        app,
        { since: cursor + 1, lines: LINES },
        { me: core.access.system('logs'), signal: stop },
      );
      for await (const row of rows) {
        if (row.time <= cursor) continue;
        newest = Math.max(newest, Math.min(row.time, now));
        if (isTrouble(row) && !isLoose(row)) note(app, row);
        if (++count % PAUSE_EVERY === 0) await new Promise((resolve) => setImmediate(resolve));
      }
      resting.delete(app);
    } catch (error) {
      resting.set(app, now + NO_LOGS);
      log.debug('The logs of an app could not be read', { app, error });
    }
    cursors.set(app, newest);
  };
  const publish = () => {
    const from = Date.now() - DAY;
    const list = [...groups.values()].filter(({ last }) => last >= from);
    if (!changed && list.length === shown) return;
    changed = false;
    shown = list.length;
    core.items.apply({
      ...{ plugin: product.id, connection: 'logs', collector: 'errors', details: false, final: true },
      items: {
        logError: list.map(({ id, app, name, sample, count, first, last }) => ({
          id,
          name,
          app,
          count,
          level: 'error',
          firstAt: first,
          lastAt: last,
          sample,
        })),
      },
    });
  };
  const save = () => {
    saved = Date.now();
    for (const { id, last } of groups.values()) if (last < saved - KEEP) drop(id);
    if (!unsaved.size && !removed.length) return;
    core.db.batch(() => {
      for (const id of removed) core.db.run('DELETE FROM logs_errors WHERE id = ?', id);
      for (const id of unsaved) {
        const { app, name, sample, count, first, last } = groups.get(id)!;
        core.db.run(
          'INSERT OR REPLACE INTO logs_errors (id, app, name, sample, count, first, last) VALUES (?, ?, ?, ?, ?, ?, ?)',
          ...[id, app, name, sample, count, first, last],
        );
      }
    });
    unsaved.clear();
    removed = [];
  };
  return {
    publish,
    save,
    async work() {
      if (busy) return;
      busy = true;
      try {
        const now = Date.now();
        const apps = core.items.all('app') as unknown as { id: string; state: string }[];
        const ids = new Set(apps.map(({ id }) => id));
        if (ids.size)
          for (const app of cursors.keys())
            if (!ids.has(app) && ![...groups.values()].some((group) => group.app === app)) cursors.delete(app);
        const list = apps.filter(
          ({ id, state }) =>
            state !== 'stopped' && (resting.get(id) ?? 0) <= now && sourcesOf(core, 'app', id).length > 0,
        );
        const turn = async () => {
          for (let app = list.pop(); app; app = list.pop()) await scanApp(app.id);
        };
        await Promise.all(Array.from({ length: AT_ONCE }, turn));
        publish();
        if (Date.now() - saved >= SAVE_EVERY) save();
      } finally {
        busy = false;
      }
    },
    ignore(id: string) {
      const group = groups.get(id);
      if (!group) return false;
      ignored.add(id);
      core.db.run(
        'INSERT OR REPLACE INTO logs_ignored (id, app, name, time) VALUES (?, ?, ?, ?)',
        id,
        group.app,
        group.name,
        Date.now(),
      );
      drop(id);
      publish();
      return true;
    },
    unignore(id: string) {
      ignored.delete(id);
      core.db.run('DELETE FROM logs_ignored WHERE id = ?', id);
    },
    ignored: () =>
      core.db.all<{ id: string; app: string; name: string; time: number }>(
        'SELECT id, app, name, time FROM logs_ignored ORDER BY time DESC',
      ),
  };
};
