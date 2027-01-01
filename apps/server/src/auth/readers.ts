import { randomBytes } from 'node:crypto';
import type { ReadToken } from '@labstead/protocol';
import type { Db } from '../core.ts';
import { hashToken } from './codes.ts';

const PREFIX = 'plr_';
const SEEN_EVERY = 5 * 60_000;
interface Row extends ReadToken {
  user: string;
}

export const createReaders = (db: Db) => ({
  add(user: string, name: string): { token: string; entry: ReadToken } {
    const token = PREFIX + randomBytes(32).toString('base64url');
    const entry = { id: randomBytes(6).toString('hex'), name, added: Date.now(), used: null };
    db.run(
      'INSERT INTO auth_readers (id, hash, user, name, added) VALUES (?, ?, ?, ?, ?)',
      entry.id,
      hashToken(token),
      user,
      name,
      entry.added,
    );
    return { token, entry };
  },
  find(token: string) {
    if (!token.startsWith(PREFIX)) return null;
    const row = db.get<Row>('SELECT id, user, name, added, used FROM auth_readers WHERE hash = ?', hashToken(token));
    if (!row) return null;
    if (Date.now() - (row.used ?? 0) > SEEN_EVERY)
      db.run('UPDATE auth_readers SET used = ? WHERE id = ?', Date.now(), row.id);
    return row;
  },
  has: (id: string, user: string) =>
    db.get('SELECT 1 FROM auth_readers WHERE id = ? AND user = ?', id, user) !== undefined,
  list: (user: string) =>
    db.all<ReadToken>('SELECT id, name, added, used FROM auth_readers WHERE user = ? ORDER BY added', user),
  remove: (user: string, id: string) =>
    db.run('DELETE FROM auth_readers WHERE user = ? AND id = ?', user, id).changes > 0,
  drop: (user: string) => void db.run('DELETE FROM auth_readers WHERE user = ?', user),
});
export type Readers = ReturnType<typeof createReaders>;
