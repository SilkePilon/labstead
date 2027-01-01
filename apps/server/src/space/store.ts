import type { Db } from '../core.ts';
import type { RootPlan } from './roots.ts';
import type { JunkRow } from './script/read.ts';
import { type Branch, pack, squeeze, stretch, type Unit, unpack } from './tree.ts';

export interface StoredUnit extends Unit {
  mount: string;
  own: boolean;
  junk: JunkRow[];
}
export interface JunkFile {
  way: 'file' | 'inside';
  path: string;
  bytes: number;
  size: number;
  changed: number;
  twin?: string;
}
export type JunkGroups = Partial<Record<'logs' | 'packages' | 'crashes' | 'downloads', JunkFile[]>>;
export interface KnownRoot {
  plan: RootPlan;
  scanned: number | null;
  junk: JunkGroups;
  fault: string | null;
}
export interface Proof {
  yes: boolean;
  size: number;
  changed: number;
  read: number;
}

const DAY = 86_400_000;
const dayOf = (time: number) => Math.floor(time / DAY);

export const createStore = (db: Db) => {
  db.migrate([
    {
      id: 'space-1',
      sql: `
        CREATE TABLE space_roots (id TEXT PRIMARY KEY, machine TEXT NOT NULL, plan TEXT NOT NULL, scanned INTEGER, junk BLOB, fault TEXT) WITHOUT ROWID;
        CREATE TABLE space_scans (root TEXT NOT NULL, time INTEGER NOT NULL, tree BLOB NOT NULL, PRIMARY KEY (root, time));
        CREATE TABLE space_sizes (root TEXT NOT NULL, day INTEGER NOT NULL, used INTEGER NOT NULL, total INTEGER NOT NULL, PRIMARY KEY (root, day)) WITHOUT ROWID;
        CREATE TABLE space_units (root TEXT NOT NULL, unit TEXT NOT NULL, time INTEGER NOT NULL, rows BLOB, PRIMARY KEY (root, unit));
        CREATE TABLE space_proofs (root TEXT NOT NULL, path TEXT NOT NULL, yes INTEGER NOT NULL, size INTEGER NOT NULL, changed INTEGER NOT NULL, read INTEGER NOT NULL, time INTEGER NOT NULL, PRIMARY KEY (root, path)) WITHOUT ROWID;
        CREATE TABLE space_runs (time INTEGER PRIMARY KEY, took INTEGER NOT NULL, problem TEXT);
        CREATE TABLE space_gone (time INTEGER NOT NULL, who TEXT NOT NULL, root TEXT NOT NULL, path TEXT NOT NULL, bytes INTEGER NOT NULL);
        CREATE INDEX space_gone_time ON space_gone (time);
      `,
    },
  ]);
  type RootRow = { id: string; plan: string; scanned: number | null; junk: Uint8Array | null; fault: string | null };
  const known = ({ plan, scanned, junk, fault }: RootRow): KnownRoot => ({
    plan: JSON.parse(plan) as RootPlan,
    scanned,
    junk: junk ? stretch<JunkGroups>(junk) : {},
    fault,
  });
  const markOf = (mount: string, path: string, own: boolean) => `${mount}\t${path}${own ? '/.' : ''}`;

  return {
    roots: () => db.all<RootRow>('SELECT * FROM space_roots ORDER BY id').map(known),
    root: (id: string) => {
      const row = db.get<RootRow>('SELECT * FROM space_roots WHERE id = ?', id);
      return row && known(row);
    },
    planned(plan: RootPlan) {
      db.run(
        `INSERT INTO space_roots (id, machine, plan) VALUES (?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET plan = excluded.plan, machine = excluded.machine`,
        plan.id,
        plan.machine,
        JSON.stringify(plan),
      );
    },
    forget(id: string) {
      db.batch(() => {
        db.run('DELETE FROM space_roots WHERE id = ?', id);
        for (const table of ['scans', 'sizes', 'units', 'proofs'])
          db.run(`DELETE FROM space_${table} WHERE root = ?`, id);
      });
    },
    fault: (id: string, fault: string | null) => db.run('UPDATE space_roots SET fault = ? WHERE id = ?', fault, id),
    size(id: string, time: number, used: number, total: number) {
      if (!total) return;
      db.run(
        `INSERT INTO space_sizes (root, day, used, total) VALUES (?, ?, ?, ?)
         ON CONFLICT (root, day) DO UPDATE SET used = excluded.used, total = excluded.total`,
        id,
        dayOf(time),
        Math.round(used),
        Math.round(total),
      );
      db.run('DELETE FROM space_sizes WHERE day < ?', dayOf(time) - 400);
    },
    sizes: (id: string, from: number) =>
      db
        .all<{ day: number; used: number }>(
          'SELECT day, used FROM space_sizes WHERE root = ? AND day >= ? ORDER BY day',
          id,
          dayOf(from),
        )
        .map(({ day, used }): [number, number] => [day * DAY, used]),
    scan(id: string, time: number, tree: Branch, junk: JunkGroups) {
      db.batch(() => {
        db.run('DELETE FROM space_scans WHERE root = ? AND time >= ?', id, dayOf(time) * DAY);
        db.run('INSERT INTO space_scans (root, time, tree) VALUES (?, ?, ?)', id, time, pack(tree));
        db.run('UPDATE space_roots SET scanned = ?, junk = ?, fault = NULL WHERE id = ?', time, squeeze(junk), id);
        db.run('DELETE FROM space_units WHERE root = ? AND rows IS NOT NULL', id);
        const old = db.all<{ time: number }>(
          'SELECT time FROM space_scans WHERE root = ? AND time < ? ORDER BY time DESC',
          id,
          time - 40 * DAY,
        );
        for (const [index, scan] of old.entries())
          if (index > 0) db.run('DELETE FROM space_scans WHERE root = ? AND time = ?', id, scan.time);
      });
    },
    junk: (id: string, junk: JunkGroups) => db.run('UPDATE space_roots SET junk = ? WHERE id = ?', squeeze(junk), id),
    replant(id: string, tree: Branch) {
      db.run(
        'UPDATE space_scans SET tree = ? WHERE root = ? AND time = (SELECT max(time) FROM space_scans WHERE root = ?)',
        pack(tree),
        id,
        id,
      );
    },
    gone(root: string, time: number, who: string, files: { path: string; bytes: number }[]) {
      db.batch(() => {
        for (const { path, bytes } of files)
          db.run(
            'INSERT INTO space_gone (time, who, root, path, bytes) VALUES (?, ?, ?, ?, ?)',
            time,
            who,
            root,
            path,
            bytes,
          );
        db.run('DELETE FROM space_gone WHERE time < ?', time - 400 * DAY);
      });
    },
    tree(id: string): Branch | undefined {
      const row = db.get<{ tree: Uint8Array }>(
        'SELECT tree FROM space_scans WHERE root = ? ORDER BY time DESC LIMIT 1',
        id,
      );
      return row && unpack(row.tree);
    },
    before(id: string, time: number): { time: number; tree: Branch } | undefined {
      const row =
        db.get<{ time: number; tree: Uint8Array }>(
          'SELECT time, tree FROM space_scans WHERE root = ? AND time <= ? ORDER BY time DESC LIMIT 1',
          id,
          time,
        ) ??
        db.get<{ time: number; tree: Uint8Array }>(
          'SELECT time, tree FROM space_scans WHERE root = ? ORDER BY time LIMIT 1',
          id,
        );
      return row && { time: row.time, tree: unpack(row.tree) };
    },
    units: {
      save(root: string, time: number, unit: StoredUnit) {
        db.run(
          'INSERT OR REPLACE INTO space_units (root, unit, time, rows) VALUES (?, ?, ?, ?)',
          root,
          markOf(unit.mount, unit.path, unit.own),
          time,
          squeeze(unit),
        );
      },
      split(root: string, time: number, mount: string, path: string) {
        db.run(
          'INSERT OR REPLACE INTO space_units (root, unit, time, rows) VALUES (?, ?, ?, NULL)',
          root,
          `split\t${mount}\t${path}`,
          time,
        );
      },
      splits: (root: string, mount: string) => {
        const start = `split\t${mount}\t`;
        return db
          .all<{ unit: string }>('SELECT unit FROM space_units WHERE root = ? AND rows IS NULL', root)
          .flatMap(({ unit }) => (unit.startsWith(start) ? unit.slice(start.length) : []));
      },
      all: (root: string) =>
        db
          .all<{ rows: Uint8Array }>('SELECT rows FROM space_units WHERE root = ? AND rows IS NOT NULL', root)
          .map(({ rows }) => stretch<StoredUnit>(rows)),
      age: (root: string) =>
        db.get<{ time: number | null }>(
          'SELECT min(time) AS time FROM space_units WHERE root = ? AND rows IS NOT NULL',
          root,
        )?.time ?? null,
      clear: (root: string) => db.run('DELETE FROM space_units WHERE root = ? AND rows IS NOT NULL', root),
    },
    proofs: {
      get(root: string, path: string): Proof | undefined {
        const row = db.get<{ yes: number; size: number; changed: number; read: number }>(
          'SELECT yes, size, changed, read FROM space_proofs WHERE root = ? AND path = ?',
          root,
          path,
        );
        return row && { ...row, yes: row.yes === 1 };
      },
      save(root: string, path: string, time: number, { yes, size, changed, read }: Proof) {
        db.run(
          'INSERT OR REPLACE INTO space_proofs (root, path, yes, size, changed, read, time) VALUES (?, ?, ?, ?, ?, ?, ?)',
          root,
          path,
          Number(yes),
          size,
          changed,
          read,
          time,
        );
        db.run('DELETE FROM space_proofs WHERE time < ?', time - 120 * DAY);
      },
    },
    runs: {
      add(time: number, took: number, problem: string | null) {
        db.run('INSERT OR REPLACE INTO space_runs (time, took, problem) VALUES (?, ?, ?)', time, took, problem);
        db.run('DELETE FROM space_runs WHERE time NOT IN (SELECT time FROM space_runs ORDER BY time DESC LIMIT 28)');
      },
      all: () =>
        db.all<{ time: number; took: number; problem: string | null }>('SELECT * FROM space_runs ORDER BY time DESC'),
    },
  };
};
export type Store = ReturnType<typeof createStore>;
