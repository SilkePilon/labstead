import type { Json } from '@labstead/sdk';
import { HostError } from '@labstead/sdk/runtime';
import type { Db } from '../core.ts';

const MOST_KEYS = 500;
const MOST_BYTES = 1024 * 1024;
const LONGEST_KEY = 200;

export const createKeep = (db: Db) => ({
  get(connection: string, key: string): Json | undefined {
    const row = db.get<{ value: string }>(
      'SELECT value FROM plugins_keep WHERE connection = ? AND key = ?',
      connection,
      key,
    );
    return row && (JSON.parse(row.value) as Json);
  },
  set(connection: string, key: string, value: Json): void {
    if (typeof key !== 'string' || key === '' || key.length > LONGEST_KEY)
      throw new HostError('input', `A key needs 1 to ${LONGEST_KEY} characters`);
    const text = JSON.stringify(value);
    if (text === undefined) throw new HostError('input', 'There is nothing to keep');
    const rest = db.get<{ count: number; size: number }>(
      `SELECT count(*) AS count, coalesce(sum(length(CAST(value AS BLOB))), 0) AS size
         FROM plugins_keep WHERE connection = ? AND key <> ?`,
      connection,
      key,
    )!;
    if (rest.count >= MOST_KEYS) throw new HostError('limit', `A connection can keep ${MOST_KEYS} keys`);
    if (rest.size + Buffer.byteLength(text) > MOST_BYTES) throw new HostError('large', 'A connection can keep 1 MB');
    db.run('INSERT OR REPLACE INTO plugins_keep (connection, key, value) VALUES (?, ?, ?)', connection, key, text);
  },
  delete(connection: string, key: string): void {
    db.run('DELETE FROM plugins_keep WHERE connection = ? AND key = ?', connection, key);
  },
});
export type Keep = ReturnType<typeof createKeep>;
