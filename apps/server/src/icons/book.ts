import type { Core } from '../core.ts';

export interface Kept {
  logo: string;
  source: string;
  size: number;
  width: number;
  height: number;
  time: number;
  proxied?: boolean;
}
export interface Row {
  page?: Kept;
  given?: Kept;
  address?: string;
  name?: string;
  from?: string;
  over?: string;
  image?: string;
  sign: string;
  looked: number;
  failed: boolean;
}
const SHARED = 3;

export const createBook = ({ db }: Pick<Core, 'db'>) => {
  db.migrate([
    {
      id: 'icons-1',
      sql: `
        CREATE TABLE icons_seen (id TEXT PRIMARY KEY, seen INTEGER NOT NULL, row TEXT NOT NULL) WITHOUT ROWID;
        CREATE TABLE icons_shared (logo TEXT PRIMARY KEY, time INTEGER NOT NULL) WITHOUT ROWID;
      `,
    },
  ]);
  const saved = db.all<{ id: string; seen: number; row: string }>('SELECT * FROM icons_seen');
  const rows = new Map(saved.map(({ id, row }) => [id, JSON.parse(row) as Row]));
  const seen = new Map(saved.map(({ id, seen: time }) => [id, time]));
  const shared = new Set(db.all<{ logo: string }>('SELECT logo FROM icons_shared').map(({ logo }) => logo));

  const put = (id: string, row: Row, time: number) => {
    rows.set(id, row);
    seen.set(id, time);
    db.run('INSERT OR REPLACE INTO icons_seen (id, seen, row) VALUES (?, ?, ?)', id, time, JSON.stringify(row));
  };
  return {
    rows,
    shared,
    put,
    touch(id: string, time: number) {
      seen.set(id, time);
      db.run('UPDATE icons_seen SET seen = ? WHERE id = ?', time, id);
    },
    seenAt: (id: string) => seen.get(id) ?? 0,
    drop(id: string) {
      rows.delete(id);
      seen.delete(id);
      db.run('DELETE FROM icons_seen WHERE id = ?', id);
    },
    uses: (logo: string) => [...rows.values()].some(({ page, given }) => page?.logo === logo || given?.logo === logo),
    unmask(time: number): string[] {
      const groups = new Map<string, Map<string, string[]>>();
      for (const [id, { page, image }] of rows) {
        if (!page?.proxied) continue;
        const group = groups.get(page.logo) ?? new Map<string, string[]>();
        groups.set(page.logo, group.set(image ?? id, [...(group.get(image ?? id) ?? []), id]));
      }
      return [...groups].flatMap(([logo, apps]) => {
        if (apps.size < SHARED) return [];
        shared.add(logo);
        db.run('INSERT OR REPLACE INTO icons_shared (logo, time) VALUES (?, ?)', logo, time);
        const ids = [...apps.values()].flat();
        for (const id of ids) {
          const { page: _page, ...row } = rows.get(id)!;
          put(id, { ...row, looked: 0 }, time);
        }
        return ids;
      });
    },
  };
};
export type Book = ReturnType<typeof createBook>;
