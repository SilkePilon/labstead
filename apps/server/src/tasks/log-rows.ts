import { deflateRawSync, inflateRawSync } from 'node:zlib';
import type { LineLevel, Task, TaskLine } from '@labstead/protocol';
import type { Db, Migration } from '../core.ts';

export const PER_CHUNK = 250;
const FIRST_CHUNKS = 4;
const LAST_CHUNKS = 16;

export const logMigrations: Migration[] = [
  {
    id: 'tasks-2',
    sql: `
      CREATE TABLE tasks_logs (
        id TEXT PRIMARY KEY, about TEXT NOT NULL, by TEXT NOT NULL, lines INTEGER NOT NULL, ended INTEGER, bad INTEGER NOT NULL DEFAULT 0
      ) WITHOUT ROWID;
      CREATE TABLE tasks_lines (log TEXT NOT NULL, first INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (log, first));
    `,
  },
];

export interface LogRow {
  id: string;
  about: (NonNullable<Task['on']> & { app?: string })[];
  by: string;
  lines: number;
  ended: number | null;
  bad: boolean;
}
type Raw = Omit<LogRow, 'about' | 'bad'> & { about: string; bad: number };
export type Line = Required<Omit<TaskLine, 'level'>> & { level?: LineLevel };
type Packed = [time: number, text: string, level: LineLevel | 0, part: string];

const pack = (lines: readonly Line[]) =>
  deflateRawSync(JSON.stringify(lines.map(({ time, text, level, part }): Packed => [time, text, level ?? 0, part])));
const unpack = (first: number, data: Uint8Array): Line[] =>
  (JSON.parse(inflateRawSync(data).toString()) as Packed[]).map(([time, text, level, part], i) => ({
    ...{ at: first + i, time, text, part },
    ...(level && { level }),
  }));

export const createLogRows = (db: Db) => {
  db.migrate(logMigrations);
  const open = (row: Raw | undefined): LogRow | undefined =>
    row && { ...row, about: JSON.parse(row.about) as LogRow['about'], bad: row.bad === 1 };
  return {
    get: (id: string) => open(db.get<Raw>('SELECT * FROM tasks_logs WHERE id = ?', id)),
    save: ({ id, about, by, lines, ended, bad }: LogRow) =>
      db.run(
        'INSERT OR REPLACE INTO tasks_logs (id, about, by, lines, ended, bad) VALUES (?, ?, ?, ?, ?, ?)',
        id,
        JSON.stringify(about),
        by,
        lines,
        ended,
        bad ? 1 : 0,
      ),
    chunks: (id: string, after: number): Line[][] =>
      db
        .all<{ first: number; data: Uint8Array }>(
          'SELECT first, data FROM tasks_lines WHERE log = ? AND first > ? ORDER BY first',
          id,
          after - PER_CHUNK,
        )
        .map(({ first, data }) => unpack(first, data)),
    put(id: string, lines: readonly Line[]) {
      if (!lines.length) return;
      db.run('INSERT OR REPLACE INTO tasks_lines (log, first, data) VALUES (?, ?, ?)', id, lines[0]!.at, pack(lines));
    },
    shorten(id: string) {
      const firsts = db.all<{ first: number }>('SELECT first FROM tasks_lines WHERE log = ? ORDER BY first', id);
      for (const { first } of firsts.slice(FIRST_CHUNKS, -LAST_CHUNKS))
        db.run('DELETE FROM tasks_lines WHERE log = ? AND first = ?', id, first);
    },
    closeAll: (now: number) => db.run('UPDATE tasks_logs SET ended = ? WHERE ended IS NULL', now),
    prune(good: number, bad: number) {
      db.run('DELETE FROM tasks_logs WHERE ended IS NOT NULL AND ended < CASE bad WHEN 1 THEN ? ELSE ? END', bad, good);
      db.run('DELETE FROM tasks_lines WHERE log NOT IN (SELECT id FROM tasks_logs)');
    },
  };
};
export type LogRows = ReturnType<typeof createLogRows>;
