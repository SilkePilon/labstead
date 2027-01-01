import type { Db, Migration } from '../core.ts';
import type { Mark } from './marks.ts';
import type { Entity, Entry } from './types.ts';

export const migrations: Migration[] = [
  {
    id: 'items-1',
    sql: `
      CREATE TABLE items_entities (
        kind TEXT NOT NULL,
        id TEXT NOT NULL,
        created INTEGER NOT NULL,
        gone INTEGER NOT NULL,
        name TEXT,
        logo TEXT,
        hidden INTEGER NOT NULL,
        PRIMARY KEY (kind, id)
      ) WITHOUT ROWID;
      CREATE TABLE items_aliases (
        kind TEXT NOT NULL,
        id TEXT NOT NULL,
        leads TEXT NOT NULL,
        PRIMARY KEY (kind, id)
      ) WITHOUT ROWID;
      CREATE TABLE items_sources (
        kind TEXT NOT NULL,
        connection TEXT NOT NULL,
        source TEXT NOT NULL,
        plugin TEXT NOT NULL,
        collector TEXT NOT NULL,
        name TEXT NOT NULL,
        entity TEXT NOT NULL,
        home TEXT NOT NULL,
        pinned INTEGER NOT NULL,
        marks TEXT NOT NULL,
        PRIMARY KEY (kind, connection, source)
      ) WITHOUT ROWID;
    `,
  },
];

export interface EntityRow {
  kind: string;
  id: string;
  created: number;
  gone: number;
  name: string | null;
  logo: string | null;
  hidden: number;
}
export interface SourceRow {
  kind: string;
  connection: string;
  source: string;
  plugin: string;
  collector: string;
  name: string;
  entity: string;
  home: string;
  pinned: number;
  marks: string;
}

const fixed = (marks: Mark[]) => JSON.stringify(marks.filter(({ moves }) => !moves));

export const createRows = (db: Db) => {
  const entities = new Map<string, () => void>();
  const sources = new Map<string, () => void>();
  const aliases = new Map<string, () => void>();
  const put = (into: Map<string, () => void>, key: string, run: () => void) => {
    into.delete(key);
    into.set(key, run);
  };
  return {
    read: () => ({
      entities: db.all<EntityRow>('SELECT * FROM items_entities'),
      sources: db.all<SourceRow>('SELECT * FROM items_sources'),
      aliases: db.all<{ kind: string; id: string; leads: string }>('SELECT * FROM items_aliases'),
    }),
    saveEntity(entity: Entity) {
      put(entities, `${entity.kind}\0${entity.id}`, () => {
        const { kind, id, created, gone, own } = entity;
        db.run(
          'INSERT OR REPLACE INTO items_entities (kind, id, created, gone, name, logo, hidden) VALUES (?, ?, ?, ?, ?, ?, ?)',
          kind,
          id,
          created,
          gone,
          own.name ?? null,
          own.logo ?? null,
          own.hidden ? 1 : 0,
        );
      });
    },
    dropEntity(kind: string, id: string) {
      put(entities, `${kind}\0${id}`, () => db.run('DELETE FROM items_entities WHERE kind = ? AND id = ?', kind, id));
    },
    saveSource(entry: Entry) {
      put(sources, `${entry.kind}\0${entry.connection}\0${entry.id}`, () => {
        if (!entry.entity) return;
        db.run(
          `INSERT OR REPLACE INTO items_sources
             (kind, connection, source, plugin, collector, name, entity, home, pinned, marks)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          entry.kind,
          entry.connection,
          entry.id,
          entry.plugin,
          entry.collector,
          entry.name,
          entry.entity.id,
          entry.home,
          entry.pinned ? 1 : 0,
          fixed(entry.marks),
        );
      });
    },
    dropSource({ kind, connection, id }: Entry) {
      put(sources, `${kind}\0${connection}\0${id}`, () =>
        db.run('DELETE FROM items_sources WHERE kind = ? AND connection = ? AND source = ?', kind, connection, id),
      );
    },
    saveAlias(kind: string, id: string, leads: string) {
      put(aliases, `${kind}\0${id}`, () =>
        db.run('INSERT OR REPLACE INTO items_aliases (kind, id, leads) VALUES (?, ?, ?)', kind, id, leads),
      );
    },
    dropAlias(kind: string, id: string) {
      put(aliases, `${kind}\0${id}`, () => db.run('DELETE FROM items_aliases WHERE kind = ? AND id = ?', kind, id));
    },
    write() {
      const open = [entities, sources, aliases];
      if (open.every((map) => map.size === 0)) return;
      db.batch(() => {
        for (const map of open) for (const run of map.values()) run();
      });
      for (const map of open) map.clear();
    },
  };
};
export type Rows = ReturnType<typeof createRows>;
