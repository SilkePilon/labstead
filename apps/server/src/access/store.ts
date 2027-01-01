import type { AccountKind } from '@labstead/protocol';
import type { Db } from '../core.ts';
import { firstLevel, type Marks } from './levels.ts';

export interface Stored {
  id: string;
  kind: AccountKind;
  name: string;
  mail: string | null;
  logo: string | null;
  level: string;
  marks: Marks;
  apps: string[] | null;
  paused: boolean;
  ready: boolean;
  added: number;
  seen: number | null;
}
interface Row extends Omit<Stored, 'marks' | 'apps' | 'paused' | 'ready'> {
  marks: string;
  apps: string | null;
  paused: number;
  ready: number;
}
const SEEN_EVERY = 5 * 60_000;

export const createAccountStore = (db: Db) => {
  db.migrate([
    {
      id: 'access-1',
      sql: `
        CREATE TABLE access_accounts (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          name TEXT NOT NULL,
          mail TEXT,
          logo TEXT,
          level TEXT NOT NULL,
          marks TEXT NOT NULL DEFAULT '{}',
          apps TEXT,
          paused INTEGER NOT NULL DEFAULT 0,
          ready INTEGER NOT NULL DEFAULT 1,
          added INTEGER NOT NULL,
          seen INTEGER
        ) WITHOUT ROWID;
        CREATE UNIQUE INDEX access_accounts_mail ON access_accounts (mail) WHERE mail IS NOT NULL;
        CREATE UNIQUE INDEX access_accounts_owner ON access_accounts (level) WHERE level = 'owner';
      `,
    },
  ]);
  const accounts = new Map<string, Stored>();
  const written = new Map<string, number>();
  for (const row of db.all<Row>('SELECT * FROM access_accounts ORDER BY added, id')) {
    accounts.set(row.id, {
      ...row,
      marks: JSON.parse(row.marks),
      apps: row.apps === null ? null : JSON.parse(row.apps),
      paused: Boolean(row.paused),
      ready: Boolean(row.ready),
    });
  }
  const put = (account: Stored) => {
    db.run(
      `INSERT INTO access_accounts (id, kind, name, mail, logo, level, marks, apps, paused, ready, added, seen)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, mail = excluded.mail, logo = excluded.logo, level = excluded.level, marks = excluded.marks,
         apps = excluded.apps, paused = excluded.paused, ready = excluded.ready, seen = excluded.seen`,
      account.id,
      account.kind,
      account.name,
      account.mail,
      account.logo,
      account.level,
      JSON.stringify(account.marks),
      account.apps && JSON.stringify(account.apps),
      Number(account.paused),
      Number(account.ready),
      account.added,
      account.seen,
    );
    accounts.set(account.id, account);
    return account;
  };
  for (const [id, name] of [
    ['chat', 'Chat'],
    ['tasks', 'Background tasks'],
  ] as const) {
    if (!accounts.has(id)) {
      put({
        id,
        kind: 'assistant',
        name,
        mail: null,
        logo: null,
        level: firstLevel.assistant,
        marks: {},
        apps: null,
        paused: false,
        ready: true,
        added: Date.now(),
        seen: null,
      });
    }
  }
  return {
    get: (id: string) => accounts.get(id),
    list: () => [...accounts.values()],
    put,
    remove(id: string) {
      db.run('DELETE FROM access_accounts WHERE id = ?', id);
      accounts.delete(id);
    },
    saw(id: string, time = Date.now()) {
      const account = accounts.get(id);
      if (!account) return;
      account.seen = time;
      if (time - (written.get(id) ?? 0) < SEEN_EVERY) return;
      written.set(id, time);
      db.run('UPDATE access_accounts SET seen = ? WHERE id = ?', time, id);
    },
  };
};
export type AccountStore = ReturnType<typeof createAccountStore>;
