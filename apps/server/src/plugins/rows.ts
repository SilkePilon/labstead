import type { Connection, PluginState } from '@labstead/protocol';
import type { Rule } from '@labstead/sdk';
import type { Core, Migration } from '../core.ts';

export const migrations: Migration[] = [
  {
    id: 'plugins-1',
    sql: `
      CREATE TABLE plugins_states (id TEXT PRIMARY KEY, state TEXT NOT NULL) WITHOUT ROWID;
      CREATE TABLE plugins_connections (
        id TEXT PRIMARY KEY,
        plugin TEXT NOT NULL,
        name TEXT NOT NULL,
        fields TEXT NOT NULL,
        secrets TEXT NOT NULL,
        app TEXT,
        machine TEXT,
        parent TEXT,
        origin TEXT NOT NULL,
        since INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE TABLE plugins_keep (
        connection TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        PRIMARY KEY (connection, key)
      ) WITHOUT ROWID;
      CREATE TABLE plugins_sources (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        checked INTEGER NOT NULL
      ) WITHOUT ROWID;
    `,
  },
  { id: 'plugins-2', sql: 'ALTER TABLE plugins_connections ADD COLUMN instance TEXT' },
];

export interface StoredState extends Pick<PluginState, 'on' | 'settings' | 'refresh' | 'keep' | 'updates' | 'alerts'> {
  rights: Record<string, Rule>;
  accepted: string[];
  declined?: string;
}
export interface Stored {
  id: string;
  plugin: string;
  name: string;
  fields: Record<string, string>;
  secrets: Record<string, string>;
  app: string | null | undefined;
  machine: string | null | undefined;
  parent: string | undefined;
  from: Connection['from'];
  since: number;
  instance?: string;
}
interface Row {
  id: string;
  plugin: string;
  name: string;
  fields: string;
  secrets: string;
  app: string | null;
  machine: string | null;
  parent: string | null;
  origin: Connection['from'];
  since: number;
  instance: string | null;
}

const NOWHERE = '';
const place = (text: string | null) => (text === null ? undefined : text === NOWHERE ? null : text);
const cell = (value: string | null | undefined) => (value === undefined ? null : (value ?? NOWHERE));

export const createPluginRows = (core: Core) => {
  const { db, secrets } = core;
  const log = core.log('plugins');
  db.migrate(migrations);
  const open = (row: Row): Record<string, string> => {
    try {
      return JSON.parse(secrets.open(row.secrets)) as Record<string, string>;
    } catch (error) {
      log.warn('The keys of a connection cannot be read with the current secret', { connection: row.id, error });
      return {};
    }
  };
  return {
    states: () =>
      new Map(
        db
          .all<{ id: string; state: string }>('SELECT * FROM plugins_states')
          .map(({ id, state }) => [id, JSON.parse(state) as StoredState]),
      ),
    saveState: (id: string, state: StoredState) =>
      db.run('INSERT OR REPLACE INTO plugins_states (id, state) VALUES (?, ?)', id, JSON.stringify(state)),
    dropState: (id: string) => db.run('DELETE FROM plugins_states WHERE id = ?', id),

    connections: () =>
      db.all<Row>('SELECT * FROM plugins_connections ORDER BY since, id').map(
        (row): Stored => ({
          ...{ id: row.id, plugin: row.plugin, name: row.name, from: row.origin, since: row.since },
          ...{ fields: JSON.parse(row.fields) as Record<string, string>, secrets: open(row) },
          ...{ app: place(row.app), machine: place(row.machine), parent: row.parent ?? undefined },
          ...(row.instance === null ? {} : { instance: row.instance }),
        }),
      ),
    saveConnection: (one: Stored) =>
      db.run(
        `INSERT OR REPLACE INTO plugins_connections
           (id, plugin, name, fields, secrets, app, machine, parent, origin, since, instance)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        one.id,
        one.plugin,
        one.name,
        JSON.stringify(one.fields),
        secrets.seal(JSON.stringify(one.secrets)),
        cell(one.app),
        cell(one.machine),
        one.parent ?? null,
        one.from,
        one.since,
        one.instance ?? null,
      ),
    dropConnection(id: string) {
      db.run('DELETE FROM plugins_connections WHERE id = ?', id);
      db.run('DELETE FROM plugins_keep WHERE connection = ?', id);
    },

    sources: () => db.all<{ id: string; source: string; checked: number }>('SELECT * FROM plugins_sources'),
    saveSource: (id: string, source: string, checked: number) =>
      db.run('INSERT OR REPLACE INTO plugins_sources (id, source, checked) VALUES (?, ?, ?)', id, source, checked),
    dropSource: (id: string) => db.run('DELETE FROM plugins_sources WHERE id = ?', id),
  };
};
export type PluginRows = ReturnType<typeof createPluginRows>;
