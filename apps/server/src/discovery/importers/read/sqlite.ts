import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Unreadable } from '../types.ts';
import type { Row } from './text.ts';

const START = 'SQLite format 3\0';
export const isSqlite = (data: Uint8Array | undefined): data is Uint8Array =>
  data !== undefined && new TextDecoder('latin1').decode(data.subarray(0, 16)) === START;

export interface Tables {
  has(table: string): boolean;
  rows(table: string, order?: string): Row[];
}

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

export function openTables<T>(
  files: { main: Uint8Array | undefined; wal?: Uint8Array },
  name: string,
  work: (tables: Tables) => T,
): T {
  if (!isSqlite(files.main)) throw new Unreadable(`${name} is not an SQLite database`);
  const folder = mkdtempSync(join(tmpdir(), 'import-'));
  const path = join(folder, 'copy.db');
  try {
    writeFileSync(path, files.main, { mode: 0o600 });
    if (files.wal?.length) writeFileSync(`${path}-wal`, files.wal, { mode: 0o600 });
    const db = new DatabaseSync(path);
    try {
      const names = new Set(
        db
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
          .all()
          .map((row) => String(row.name)),
      );
      return work({
        has: (table) => names.has(table),
        rows: (table, order) =>
          names.has(table)
            ? (db.prepare(`SELECT * FROM ${quoted(table)}${order ? ` ORDER BY ${quoted(order)}` : ''}`).all() as Row[])
            : [],
      });
    } finally {
      db.close();
    }
  } catch (error) {
    if (error instanceof Unreadable) throw error;
    throw new Unreadable(`${name} cannot be read: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
