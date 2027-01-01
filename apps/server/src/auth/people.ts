import { getAuthenticatorName } from '@better-auth/passkey';
import type { SignInMethod, Way } from '@labstead/protocol';
import type { Db } from '../core.ts';

interface Passkey {
  id: string;
  name: string | null;
  credentialID: string;
  aaguid: string | null;
  createdAt: string | null;
  host: string | null;
  used: number | null;
}
const named = ({ name, aaguid }: Passkey) => name || getAuthenticatorName(aaguid) || 'Passkey';

export const createPeople = (db: Db) => {
  const count = (sql: string, ...values: string[]) =>
    db.get<{ count: number }>(`SELECT count(*) AS count ${sql}`, ...values)!.count;
  const people = {
    email: (id: string) => `${id}@account.invalid`,
    add(id: string, name: string) {
      const now = new Date().toISOString();
      db.run(
        `INSERT INTO auth_users (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, updatedAt = excluded.updatedAt`,
        id,
        name,
        people.email(id),
        now,
        now,
      );
    },
    remove(id: string) {
      db.run('DELETE FROM auth_keys WHERE user = ?', id);
      db.run('DELETE FROM auth_users WHERE id = ?', id);
    },
    setPassword(id: string, hash: string) {
      const now = new Date().toISOString();
      db.batch(() => {
        db.run("DELETE FROM auth_logins WHERE userId = ? AND providerId = 'credential'", id);
        db.run(
          "INSERT INTO auth_logins (id, accountId, providerId, userId, password, createdAt, updatedAt) VALUES (?, ?, 'credential', ?, ?, ?, ?)",
          `password-${id}`,
          id,
          id,
          hash,
          now,
          now,
        );
      });
    },
    password: (id: string) =>
      db.get<{ password: string; updatedAt: string }>(
        "SELECT password, updatedAt FROM auth_logins WHERE userId = ? AND providerId = 'credential' AND password IS NOT NULL",
        id,
      ) ?? null,
    passkeys: (id: string) =>
      db.all<Passkey>(
        `SELECT p.id, p.name, p.credentialID, p.aaguid, p.createdAt, k.host, k.used FROM auth_passkeys p
         LEFT JOIN auth_keys k ON k.credential = p.credentialID WHERE p.userId = ? ORDER BY p.createdAt`,
        id,
      ),
    used(user: string, credential: string, host: string, added = false) {
      db.run(
        `INSERT INTO auth_keys (credential, user, host, used) VALUES (?, ?, ?, ?)
         ON CONFLICT (credential) DO UPDATE SET used = excluded.used`,
        credential,
        user,
        host,
        added ? null : Date.now(),
      );
    },
    methods(id: string, host: string): SignInMethod[] {
      const password = people.password(id);
      const used = db.get<{ used: number | null }>(
        'SELECT used FROM auth_keys WHERE credential = ?',
        `password:${id}`,
      )?.used;
      return [
        ...people.passkeys(id).map((key) => ({
          id: key.id,
          type: 'passkey' as const,
          name: named(key),
          added: key.createdAt ? Date.parse(key.createdAt) : 0,
          used: key.used,
          ...(key.host ? { host: key.host } : {}),
          here: key.host === host,
        })),
        ...(password
          ? [
              {
                id: 'password',
                type: 'password' as const,
                name: 'Password',
                added: Date.parse(password.updatedAt),
                used: used ?? null,
                here: true,
              },
            ]
          : []),
      ];
    },
    ways(host: string, passkeys: boolean): Way[] {
      const keys =
        passkeys &&
        count('FROM auth_keys k JOIN auth_passkeys p ON p.credentialID = k.credential WHERE k.host = ?', host) > 0;
      const words = count("FROM auth_logins WHERE providerId = 'credential' AND password IS NOT NULL") > 0;
      return [...(keys ? (['passkey'] as const) : []), ...(words || !keys ? (['password'] as const) : [])];
    },
    via(id: string) {
      const keys = count('FROM auth_passkeys WHERE userId = ?', id) > 0;
      return keys ? 'Passkey' : people.password(id) ? 'Password' : '';
    },
    forget(id: string, method: string) {
      if (method === 'password')
        return db.run("DELETE FROM auth_logins WHERE userId = ? AND providerId = 'credential'", id).changes > 0;
      return db.batch(() => {
        db.run(
          'DELETE FROM auth_keys WHERE credential IN (SELECT credentialID FROM auth_passkeys WHERE id = ? AND userId = ?)',
          method,
          id,
        );
        return db.run('DELETE FROM auth_passkeys WHERE id = ? AND userId = ?', method, id).changes > 0;
      });
    },
    signOut(id: string, except?: string) {
      db.run('DELETE FROM auth_sessions WHERE userId = ? AND id <> ?', id, except ?? '');
    },
    signedIn: (id: string, session: string) =>
      db.get(
        'SELECT 1 FROM auth_sessions WHERE id = ? AND userId = ? AND expiresAt > ?',
        session,
        id,
        new Date().toISOString(),
      ) !== undefined,
  };
  return people;
};
export type People = ReturnType<typeof createPeople>;
