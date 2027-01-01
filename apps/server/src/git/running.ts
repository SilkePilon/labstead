import { randomUUID } from 'node:crypto';
import type { part } from '@labstead/sdk';
import type { Core } from '../core.ts';
import { imageParts } from './summary.ts';

export interface SeenImage {
  id: string;
  app: string;
  time: number;
  part: string | null;
  plugin: string;
  before: string;
  after: string;
}
export interface Running {
  look(app?: string): void;
  list(app: string, since: number): SeenImage[];
  get(id: string): SeenImage | undefined;
}

const KEEP_MS = 400 * 86_400_000;

export const createRunning = (core: Core, onSeen: (seen: SeenImage) => void): Running => {
  const known = new Map<string, string>();
  for (const { app, image, version } of core.db.all<{ app: string; image: string; version: string }>(
    'SELECT app, image, version FROM git_running',
  ))
    known.set(`${app}\0${image}`, version);
  core.db.run('DELETE FROM git_images WHERE time < ?', Date.now() - KEEP_MS);

  const look: Running['look'] = (only) => {
    const newest = new Map<
      string,
      { at: number; version: string; part: string; plugin: string; app: string; image: string }
    >();
    for (const item of core.items.all<typeof part>('part')) {
      if (!item.app || !item.image || item.state !== 'running' || (only && item.app !== only)) continue;
      const { repo, tag } = imageParts(item.image);
      const label = item.version ?? tag ?? '';
      const version = item.digest ? `${label}@${item.digest}` : label;
      if (!version) continue;
      const key = `${item.app}\0${repo}`;
      const at = item.startedAt ?? item.since ?? 0;
      if (at >= (newest.get(key)?.at ?? -1))
        newest.set(key, { at, version, part: item.id, plugin: item.from[0]?.plugin ?? '', app: item.app, image: repo });
    }
    for (const [key, { at, version, part: id, plugin, app, image }] of newest) {
      const before = known.get(key);
      if (before === version) continue;
      const [oldTag, oldDigest] = (before ?? '').split('@');
      const [tag, digest] = version.split('@');
      known.set(key, version);
      core.db.run(
        `INSERT INTO git_running (app, image, version, since) VALUES (?, ?, ?, ?)
         ON CONFLICT (app, image) DO UPDATE SET version = excluded.version, since = excluded.since`,
        app,
        image,
        version,
        at || Date.now(),
      );
      const unsure = oldTag === tag && (!oldDigest || !digest);
      if (before === undefined || unsure) continue;
      const seen: SeenImage = {
        id: `image-${randomUUID().slice(0, 8)}`,
        app,
        time: at || Date.now(),
        part: id,
        plugin,
        before: `${image}:${before}`,
        after: `${image}:${version}`,
      };
      core.db.run(
        'INSERT INTO git_images (id, app, time, part, plugin, before, after) VALUES (?, ?, ?, ?, ?, ?, ?)',
        seen.id,
        seen.app,
        seen.time,
        seen.part,
        seen.plugin,
        seen.before,
        seen.after,
      );
      onSeen(seen);
    }
  };
  return {
    look,
    list: (app, since) =>
      core.db.all<SeenImage>('SELECT * FROM git_images WHERE app = ? AND time >= ? ORDER BY time DESC', app, since),
    get: (id) => core.db.get<SeenImage>('SELECT * FROM git_images WHERE id = ?', id),
  };
};
