import type { Past, UpdatePolicy, UpdateRules } from '@labstead/protocol';
import type { Db, Migration } from '../core.ts';
import type { Found } from './types.ts';

export const migrations: Migration[] = [
  {
    id: 'updates-1',
    sql: `
      CREATE TABLE updates_tracked (
        id TEXT PRIMARY KEY, found TEXT, next INTEGER NOT NULL, checked INTEGER, changed INTEGER, tries INTEGER NOT NULL DEFAULT 0, fault TEXT
      ) WITHOUT ROWID;
      CREATE TABLE updates_cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, time INTEGER NOT NULL) WITHOUT ROWID;
      CREATE TABLE updates_policies (id TEXT PRIMARY KEY, policy TEXT NOT NULL) WITHOUT ROWID;
      CREATE TABLE updates_skips (id TEXT PRIMARY KEY, version TEXT NOT NULL, time INTEGER NOT NULL) WITHOUT ROWID;
      CREATE TABLE updates_plans (id TEXT PRIMARY KEY, version TEXT NOT NULL, way TEXT NOT NULL, time INTEGER, by TEXT NOT NULL) WITHOUT ROWID;
      CREATE TABLE updates_values (name TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
      CREATE TABLE updates_runs (
        id TEXT PRIMARY KEY, target TEXT NOT NULL, state TEXT NOT NULL, started INTEGER NOT NULL, ended INTEGER, run TEXT NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX updates_runs_ended ON updates_runs (ended);
      CREATE INDEX updates_runs_target ON updates_runs (target, ended);
    `,
  },
];

export const firstRules: UpdateRules = {
  small: 'manual',
  major: 'manual',
  security: true,
  age: 0,
  window: null,
  parallel: 3,
  group: true,
  failure: 'undo',
};

export interface TrackedRow {
  id: string;
  found: Found | null;
  next: number;
  checked: number | null;
  changed: number | null;
  tries: number;
  fault: string | null;
}
export interface PlanRow {
  id: string;
  version: string;
  way: 'time' | 'idle' | 'window' | 'rule';
  time: number | null;
  by: string;
}
export interface RunRow<Run> {
  id: string;
  target: string;
  state: string;
  started: number;
  ended: number | null;
  run: Run;
}
type Raw<T, K extends keyof T> = Omit<T, K> & Record<K, string>;

export const createStore = (db: Db, now: () => number) => {
  const value = <T>(name: string): T | undefined => {
    const row = db.get<{ value: string }>('SELECT value FROM updates_values WHERE name = ?', name);
    return row && (JSON.parse(row.value) as T);
  };
  const put = (name: string, content: unknown) =>
    db.run('INSERT OR REPLACE INTO updates_values (name, value) VALUES (?, ?)', name, JSON.stringify(content));
  const openRow = (row: Raw<TrackedRow, 'found'> | undefined): TrackedRow | undefined =>
    row && { ...row, found: row.found ? (JSON.parse(row.found) as Found) : null };
  const openRun = <Run>(row: Raw<RunRow<Run>, 'run'>): RunRow<Run> => ({ ...row, run: JSON.parse(row.run) as Run });

  return {
    value,
    put,
    rules: (): UpdateRules => ({ ...firstRules, ...value<UpdateRules>('rules') }),
    tracked: {
      get: (id: string) => openRow(db.get<Raw<TrackedRow, 'found'>>('SELECT * FROM updates_tracked WHERE id = ?', id)),
      all: () => db.all<Raw<TrackedRow, 'found'>>('SELECT * FROM updates_tracked').map((row) => openRow(row)!),
      save({ id, found, next, checked, changed, tries, fault }: TrackedRow) {
        db.run(
          'INSERT OR REPLACE INTO updates_tracked (id, found, next, checked, changed, tries, fault) VALUES (?, ?, ?, ?, ?, ?, ?)',
          id,
          found && JSON.stringify(found),
          next,
          checked,
          changed,
          tries,
          fault,
        );
      },
      drop: (id: string) => db.run('DELETE FROM updates_tracked WHERE id = ?', id),
    },
    cache: {
      get<T>(key: string, age = Number.POSITIVE_INFINITY): T | undefined {
        const row = db.get<{ value: string; time: number }>('SELECT value, time FROM updates_cache WHERE key = ?', key);
        return row && now() - row.time <= age ? (JSON.parse(row.value) as T) : undefined;
      },
      set: (key: string, content: unknown) =>
        db.run(
          'INSERT OR REPLACE INTO updates_cache (key, value, time) VALUES (?, ?, ?)',
          key,
          JSON.stringify(content),
          now(),
        ),
      drop: (key: string) => db.run('DELETE FROM updates_cache WHERE key = ?', key),
      clean: (before: number) => db.run('DELETE FROM updates_cache WHERE time < ?', before).changes,
    },
    policies: {
      all: (): Record<string, UpdatePolicy> =>
        Object.fromEntries(
          db
            .all<{ id: string; policy: string }>('SELECT * FROM updates_policies')
            .map(({ id, policy }) => [id, JSON.parse(policy)]),
        ),
      set(id: string, policy: UpdatePolicy) {
        const kept = Object.fromEntries(
          Object.entries(policy).filter(([, choice]) => choice !== undefined && choice !== false),
        );
        if (Object.keys(kept).length)
          db.run('INSERT OR REPLACE INTO updates_policies (id, policy) VALUES (?, ?)', id, JSON.stringify(kept));
        else db.run('DELETE FROM updates_policies WHERE id = ?', id);
      },
    },
    skips: {
      all: () =>
        new Map(
          db
            .all<{ id: string; version: string }>('SELECT * FROM updates_skips')
            .map(({ id, version }) => [id, version]),
        ),
      set: (id: string, version: string) =>
        db.run('INSERT OR REPLACE INTO updates_skips (id, version, time) VALUES (?, ?, ?)', id, version, now()),
      drop: (id: string) => db.run('DELETE FROM updates_skips WHERE id = ?', id),
    },
    plans: {
      all: () => new Map(db.all<PlanRow>('SELECT * FROM updates_plans').map((row) => [row.id, row])),
      set: ({ id, version, way, time, by }: PlanRow) =>
        db.run(
          'INSERT OR REPLACE INTO updates_plans (id, version, way, time, by) VALUES (?, ?, ?, ?, ?)',
          id,
          version,
          way,
          time,
          by,
        ),
      drop: (id: string) => db.run('DELETE FROM updates_plans WHERE id = ?', id),
      forget: () => db.run("DELETE FROM updates_plans WHERE way = 'rule'"),
    },
    runs: {
      save: <Run>({ id, target, state, started, ended, run }: RunRow<Run>) =>
        db.run(
          'INSERT OR REPLACE INTO updates_runs (id, target, state, started, ended, run) VALUES (?, ?, ?, ?, ?, ?)',
          id,
          target,
          state,
          started,
          ended,
          JSON.stringify(run),
        ),
      get<Run>(id: string): RunRow<Run> | undefined {
        const row = db.get<Raw<RunRow<Run>, 'run'>>('SELECT * FROM updates_runs WHERE id = ?', id);
        return row && openRun(row);
      },
      open: <Run>(): RunRow<Run>[] =>
        db.all<Raw<RunRow<Run>, 'run'>>('SELECT * FROM updates_runs WHERE ended IS NULL ORDER BY started').map(openRun),
      ended: <Run>(before: number, limit: number): RunRow<Run>[] =>
        db
          .all<Raw<RunRow<Run>, 'run'>>(
            'SELECT * FROM updates_runs WHERE ended < ? ORDER BY ended DESC LIMIT ?',
            before,
            limit,
          )
          .map(openRun),
      of: <Run>(target: string, limit: number): RunRow<Run>[] =>
        db
          .all<Raw<RunRow<Run>, 'run'>>(
            'SELECT * FROM updates_runs WHERE target = ? AND ended IS NOT NULL ORDER BY ended DESC LIMIT ?',
            target,
            limit,
          )
          .map(openRun),
      since: <Run>(time: number): RunRow<Run>[] =>
        db
          .all<Raw<RunRow<Run>, 'run'>>('SELECT * FROM updates_runs WHERE ended >= ? ORDER BY ended DESC', time)
          .map(openRun),
      clean: (before: number) => db.run('DELETE FROM updates_runs WHERE ended < ?', before).changes,
    },
  };
};
export type Store = ReturnType<typeof createStore>;
export type { Past };
