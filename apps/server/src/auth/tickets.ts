import type { Ticket } from '@labstead/protocol';
import type { Db } from '../core.ts';
import { hashCode, newCode } from './codes.ts';

export type Reason = Ticket['reason'];
export interface StoredTicket {
  account: string;
  reason: Reason;
  until: number;
}
const HOUR = 3_600_000;
export const lasts: Record<Reason, number> = { claim: HOUR / 2, invite: 24 * HOUR, return: HOUR };

export const createTickets = (db: Db) => ({
  make(account: string, reason: Reason, now = Date.now()) {
    const code = newCode();
    const until = now + lasts[reason];
    db.batch(() => {
      db.run('DELETE FROM auth_tickets WHERE account = ?', account);
      db.run(
        'INSERT INTO auth_tickets (hash, account, reason, until) VALUES (?, ?, ?, ?)',
        hashCode(code),
        account,
        reason,
        until,
      );
    });
    return { code, until };
  },
  find: (code: string, now = Date.now()) =>
    db.get<StoredTicket>(
      'SELECT account, reason, until FROM auth_tickets WHERE hash = ? AND until > ?',
      hashCode(code),
      now,
    ) ?? null,
  take: (code: string, now = Date.now()) =>
    db.get<StoredTicket>(
      'DELETE FROM auth_tickets WHERE hash = ? AND until > ? RETURNING account, reason, until',
      hashCode(code),
      now,
    ) ?? null,
  invited: (account: string) =>
    db.get<{ until: number }>("SELECT until FROM auth_tickets WHERE account = ? AND reason = 'invite'", account) ??
    null,
  drop(account: string) {
    db.run('DELETE FROM auth_tickets WHERE account = ?', account);
  },
  tidy(now = Date.now()) {
    db.run("DELETE FROM auth_tickets WHERE until < ? AND reason <> 'invite'", now);
  },
});
export type Tickets = ReturnType<typeof createTickets>;
