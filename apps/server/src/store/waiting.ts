import type { AppPlan, Change } from '@labstead/sdk';
import type { Core, Migration } from '../core.ts';

export interface Order {
  entry: string;
  target: string;
  connection: string;
  by: string;
  address: string;
  plan: AppPlan;
  files: Change[];
  connect: Record<string, Record<string, string>>;
}

export const migrations: Migration[] = [
  {
    id: 'store-1',
    sql: 'CREATE TABLE store_waiting (change TEXT PRIMARY KEY, work TEXT NOT NULL) WITHOUT ROWID;',
  },
];

export const createWaiting = ({ db, secrets }: Core) => ({
  add: (change: string, work: Order) =>
    db.run('INSERT OR REPLACE INTO store_waiting VALUES (?, ?)', change, secrets.seal(JSON.stringify(work))),
  take(change: string): Order | undefined {
    const row = db.get<{ work: string }>('SELECT work FROM store_waiting WHERE change = ?', change);
    if (!row) return undefined;
    db.run('DELETE FROM store_waiting WHERE change = ?', change);
    return JSON.parse(secrets.open(row.work)) as Order;
  },
  list: () => db.all<{ change: string }>('SELECT change FROM store_waiting').map(({ change }) => change),
});
