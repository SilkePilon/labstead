import { randomUUID } from 'node:crypto';
import type { ChangeEdit, ChangeOrder, ChangeRecord, Core } from '../core.ts';
import type { Checkout } from './checkout.ts';
import type { PartPlaces } from './places.ts';

export interface Kept extends ChangeRecord {
  order: ChangeOrder;
  back: ChangeEdit[];
  places: PartPlaces;
  connection?: string;
  repoName?: string;
  into?: string;
  checkout?: Checkout;
  syncedFrom?: Record<string, string | undefined>;
}
export interface Records {
  add(record: Omit<Kept, 'id' | 'started' | 'ended' | 'down'>): Kept;
  save(record: Kept, change: Partial<Kept>): Kept;
  get(id: string): Kept | undefined;
  list(filter?: { app?: string; since?: number; open?: boolean }): Kept[];
}
interface Row {
  data: string;
}

const KEEP_MS = 400 * 86_400_000;
const open = "'writing','open','merging','syncing','starting'";

export const migrations = [
  {
    id: 'git-1',
    sql: `
      CREATE TABLE git_changes (
        id TEXT PRIMARY KEY, started INTEGER NOT NULL, state TEXT NOT NULL, data TEXT NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX git_changes_started ON git_changes (started);
      CREATE TABLE git_change_apps (
        app TEXT NOT NULL, change TEXT NOT NULL REFERENCES git_changes (id) ON DELETE CASCADE,
        PRIMARY KEY (app, change)
      ) WITHOUT ROWID;
      CREATE TABLE git_commits (
        repo TEXT NOT NULL, hash TEXT NOT NULL, place TEXT NOT NULL, time INTEGER NOT NULL, data TEXT NOT NULL,
        PRIMARY KEY (repo, hash, place)
      ) WITHOUT ROWID;
      CREATE TABLE git_running (
        app TEXT NOT NULL, image TEXT NOT NULL, version TEXT NOT NULL, since INTEGER NOT NULL,
        PRIMARY KEY (app, image)
      ) WITHOUT ROWID;
      CREATE TABLE git_images (
        id TEXT PRIMARY KEY, app TEXT NOT NULL, time INTEGER NOT NULL, part TEXT, plugin TEXT NOT NULL,
        before TEXT NOT NULL, after TEXT NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX git_images_app ON git_images (app, time);
    `,
  },
  {
    id: 'git-2',
    sql: `
      CREATE TABLE git_labels (hash TEXT PRIMARY KEY, time INTEGER NOT NULL, data TEXT NOT NULL) WITHOUT ROWID;
    `,
  },
];

export const createRecords = (core: Core): Records => {
  const read = ({ data }: Row) => JSON.parse(core.secrets.open(data)) as Kept;
  const write = (record: Kept) => core.secrets.seal(JSON.stringify(record));
  core.db.run('DELETE FROM git_changes WHERE started < ?', Date.now() - KEEP_MS);

  return {
    add(input) {
      const record: Kept = { ...input, id: randomUUID().slice(0, 8), started: Date.now(), ended: null, down: null };
      core.db.batch(() => {
        core.db.run(
          'INSERT INTO git_changes (id, started, state, data) VALUES (?, ?, ?, ?)',
          record.id,
          record.started,
          record.state,
          write(record),
        );
        for (const app of record.apps)
          core.db.run('INSERT INTO git_change_apps (app, change) VALUES (?, ?)', app, record.id);
      });
      core.bus.emit('change', { change: plain(record) });
      return record;
    },
    save(record, change) {
      Object.assign(record, change);
      core.db.run('UPDATE git_changes SET state = ?, data = ? WHERE id = ?', record.state, write(record), record.id);
      core.bus.emit('change', { change: plain(record) });
      return record;
    },
    get(id) {
      const row = core.db.get<Row>('SELECT data FROM git_changes WHERE id = ?', id);
      return row && read(row);
    },
    list({ app, since = 0, open: only } = {}) {
      const state = only ? `AND c.state IN (${open})` : '';
      const rows =
        app === undefined
          ? core.db.all<Row>(
              `SELECT c.data FROM git_changes c WHERE c.started >= ? ${state} ORDER BY c.started DESC`,
              since,
            )
          : core.db.all<Row>(
              `SELECT c.data FROM git_change_apps a JOIN git_changes c ON c.id = a.change
               WHERE a.app = ? AND c.started >= ? ${state} ORDER BY c.started DESC`,
              app,
              since,
            );
      return rows.map(read);
    },
  };
};

export const plain = (record: Kept): ChangeRecord => {
  const {
    order: _order,
    back: _back,
    places: _places,
    connection: _connection,
    repoName: _repo,
    into: _into,
    checkout: _checkout,
    syncedFrom: _from,
    ...shown
  } = record;
  return shown;
};
