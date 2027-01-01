import { accessSync, chmodSync, closeSync, constants, existsSync, mkdirSync, openSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import type { Cell, Db, Migration } from '../core.ts';
import { messageOf, StartFault } from '../problem.ts';
import { product } from '../product.ts';

const KEPT_STATEMENTS = 400;

export interface OwnDb extends Db {
  raw: DatabaseSync;
  settle(version: string): void;
  note(name: string): string | undefined;
  write(name: string, value: string): void;
}

export const prepareFolder = (folder: string) => {
  const user = process.getuid?.() ?? 0;
  const help = `Give user ${user} write access, for example: chown -R ${user} ${folder}`;
  try {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    accessSync(folder, constants.R_OK | constants.W_OK | constants.X_OK);
  } catch (error) {
    throw new StartFault(`The data folder ${folder} is not writable (${messageOf(error)}). ${help}`);
  }
  if (statSync(folder).uid === user && statSync(folder).mode & 0o007) chmodSync(folder, 0o700);
};

const open = (path: string) => {
  try {
    if (path !== ':memory:' && !existsSync(path)) closeSync(openSync(path, 'a', 0o600));
    const raw = new DatabaseSync(path, { timeout: 5000 });
    raw.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;
      PRAGMA temp_store = MEMORY;
      PRAGMA cache_size = -8000;
      PRAGMA journal_size_limit = 16777216;
      CREATE TABLE IF NOT EXISTS db_migrations (id TEXT PRIMARY KEY, time INTEGER NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS db_notes (name TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
    `);
    return raw;
  } catch (error) {
    const reason = messageOf(error);
    if (/not a database|malformed/i.test(reason))
      throw new StartFault(
        `The database ${path} is damaged (${reason}). Put back a copy of this file, or move it away to start empty`,
      );
    if (/locked|busy/i.test(reason))
      throw new StartFault(
        `The database ${path} is in use by another program (${reason}). Stop the other copy of ${product.name} first`,
      );
    throw new StartFault(
      `The database ${path} can not be opened (${reason}). Check the permissions of the data folder and the free space`,
    );
  }
};

export const openDb = (path: string): OwnDb => {
  const raw = open(path);
  const statements = new Map<string, StatementSync>();
  const known = new Set<string>();
  let depth = 0;
  let closed = false;

  const prepared = (sql: string) => {
    const kept = statements.get(sql);
    if (kept) {
      statements.delete(sql);
      statements.set(sql, kept);
      return kept;
    }
    const statement = raw.prepare(sql);
    statements.set(sql, statement);
    if (statements.size > KEPT_STATEMENTS) statements.delete(statements.keys().next().value!);
    return statement;
  };
  const db: OwnDb = {
    raw,
    run: (sql, ...values) => ({ changes: Number(prepared(sql).run(...values).changes) }),
    get: <T>(sql: string, ...values: Cell[]) => prepared(sql).get(...values) as T | undefined,
    all: <T>(sql: string, ...values: Cell[]) => prepared(sql).all(...values) as T[],
    batch(work) {
      const mark = `level${depth}`;
      raw.exec(depth ? `SAVEPOINT ${mark}` : 'BEGIN IMMEDIATE');
      depth++;
      try {
        const result = work();
        if (result instanceof Promise) throw new Error('db.batch only runs work that is not async');
        raw.exec(depth > 1 ? `RELEASE ${mark}` : 'COMMIT');
        return result;
      } catch (error) {
        if (raw.isTransaction) raw.exec(depth > 1 ? `ROLLBACK TO ${mark}; RELEASE ${mark}` : 'ROLLBACK');
        throw error;
      } finally {
        depth--;
      }
    },
    migrate(migrations: Migration[]) {
      for (const { id } of migrations) {
        if (known.has(id)) throw new Error(`Two migrations are called ${id}`);
        known.add(id);
      }
      const done = new Set(db.all<{ id: string }>('SELECT id FROM db_migrations').map(({ id }) => id));
      const open = migrations.filter(({ id }) => !done.has(id));
      if (!open.length) return;
      db.batch(() => {
        for (const { id, sql } of open) {
          try {
            raw.exec(sql);
          } catch (error) {
            throw new StartFault(
              `The database could not be updated, step ${id} failed (${messageOf(error)}). Nothing was changed`,
            );
          }
          db.run('INSERT INTO db_migrations (id, time) VALUES (?, ?)', id, Date.now());
        }
      });
    },
    settle(version) {
      const strange = db.all<{ id: string }>('SELECT id FROM db_migrations').filter(({ id }) => !known.has(id));
      if (strange.length) {
        const made = db.note('version') ?? 'a newer version';
        throw new StartFault(
          `The data folder was last used by ${product.name} ${made}, which is newer than this version (${version}). Install ${made} or newer. Nothing was changed`,
        );
      }
      if (db.note('version') !== version) db.write('version', version);
    },
    note: (name) => db.get<{ value: string }>('SELECT value FROM db_notes WHERE name = ?', name)?.value,
    write(name, value) {
      db.run(
        'INSERT INTO db_notes (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value',
        name,
        value,
      );
    },
    close() {
      if (closed) return;
      closed = true;
      statements.clear();
      raw.exec('PRAGMA optimize; PRAGMA wal_checkpoint(TRUNCATE);');
      raw.close();
    },
  };
  return db;
};

export const dbPath = (folder: string, demo: boolean) => join(folder, demo ? 'demo.db' : `${product.id}.db`);
