import type { LogEntry } from '@labstead/protocol';
import type { Audit, Core } from '../core.ts';

const YEAR = 365 * 86_400_000;
const DAY = 86_400_000;
interface Row {
  id: number;
  time: number;
  who_id: string;
  who_name: string;
  who_kind: LogEntry['who']['kind'];
  what: string;
  on_kind: string | null;
  on_id: string | null;
  on_name: string | null;
  result: LogEntry['result'];
  note: string | null;
}
const entryOf = (row: Row): LogEntry => ({
  id: String(row.id),
  time: row.time,
  who: { id: row.who_id, name: row.who_name, kind: row.who_kind },
  what: row.what,
  ...(row.on_kind && row.on_id ? { on: { kind: row.on_kind, id: row.on_id, name: row.on_name ?? row.on_id } } : {}),
  result: row.result,
  ...(row.note ? { note: row.note } : {}),
});

export interface OwnAudit extends Audit {
  tidy(now?: number): number;
}
export const createAudit = (core: Core): OwnAudit => {
  const { db } = core;
  db.migrate([
    {
      id: 'audit-1',
      sql: `
        CREATE TABLE audit_entries (
          id INTEGER PRIMARY KEY,
          time INTEGER NOT NULL,
          who_id TEXT NOT NULL,
          who_name TEXT NOT NULL,
          who_kind TEXT NOT NULL,
          what TEXT NOT NULL,
          on_kind TEXT,
          on_id TEXT,
          on_name TEXT,
          result TEXT NOT NULL,
          note TEXT
        );
        CREATE UNIQUE INDEX audit_entries_time ON audit_entries (time);
        CREATE INDEX audit_entries_who ON audit_entries (who_id, time);
      `,
    },
  ]);
  let last = db.get<{ time: number | null }>('SELECT max(time) AS time FROM audit_entries')?.time ?? 0;
  let tidied = 0;
  const audit = {
    add(entry: Omit<LogEntry, 'id' | 'time'>) {
      const now = Date.now();
      last = Math.max(now, last + 1);
      db.run(
        `INSERT INTO audit_entries (time, who_id, who_name, who_kind, what, on_kind, on_id, on_name, result, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        last,
        entry.who.id,
        entry.who.name,
        entry.who.kind,
        entry.what.slice(0, 500),
        entry.on?.kind ?? null,
        entry.on?.id ?? null,
        entry.on?.name ?? null,
        entry.result,
        entry.note?.slice(0, 2000) ?? null,
      );
      if (now - tidied > DAY) audit.tidy(now);
    },
    read({ before, who, limit }: { before?: number; who?: string; limit: number }) {
      const from = before ?? Number.MAX_SAFE_INTEGER;
      const rows = who
        ? db.all<Row>(
            'SELECT * FROM audit_entries WHERE who_id = ? AND time < ? ORDER BY time DESC LIMIT ?',
            who,
            from,
            limit,
          )
        : db.all<Row>('SELECT * FROM audit_entries WHERE time < ? ORDER BY time DESC LIMIT ?', from, limit);
      return rows.map(entryOf);
    },
    tidy(now = Date.now()) {
      tidied = now;
      return db.run('DELETE FROM audit_entries WHERE time < ?', now - YEAR).changes;
    },
  };
  return audit;
};
