import type { app, change, Draft, gitops, Item, repo } from '@labstead/sdk';
import type { Core } from '../core.ts';
import { messageOf } from '../problem.ts';
import { type FileLines, readDiff } from './lines.ts';
import type { GitRepos } from './repos.ts';
import { type Summary, summarize } from './summary.ts';

type Change = Item<typeof change>;
type Labeled = Draft<typeof change>;
interface Spot {
  app: string;
  name: string;
  path: string;
}
export interface Labels {
  look(): void;
  list(since: number): Labeled[];
}

const DAY = 86_400_000;
const RECENT_MS = 14 * DAY;
const MOST_AT_ONCE = 40;
const WAIT_MS = 2000;

const plainPath = (path: string) => path.replace(/^\.?\/+|\/+$/g, '');
const keyOf = (connection: string, id: string) => `${connection}\0${id}`;
const holds = (spot: Spot, { path }: FileLines) => path === spot.path || path.startsWith(`${spot.path}/`);

export const createLabels = (core: Core, repos: GitRepos, onNew: () => void): Labels => {
  const log = core.log('changes');
  const done = new Set(core.db.all<{ hash: string }>('SELECT hash FROM git_labels').map(({ hash }) => hash));
  core.db.run('DELETE FROM git_labels WHERE time < ?', Date.now() - 60 * DAY);
  let busy = false;
  let waiting = false;

  const spotsNow = async (): Promise<Map<string, { address: string; spots: Spot[] }>> => {
    const byAddress = new Map<string, Spot[]>();
    for (const one of core.items.all<typeof app>('app')) {
      const ops = one.gitops ? core.items.one<typeof gitops>('gitops', one.gitops) : undefined;
      const address = ops?.repo ?? one.repo;
      const path = plainPath(one.repoPath ?? ops?.path ?? '');
      if (address && path)
        byAddress.set(address, [...(byAddress.get(address) ?? []), { app: one.id, name: one.name, path }]);
    }
    const found = new Map<string, { address: string; spots: Spot[] }>();
    for (const [address, spots] of byAddress) {
      const place = await repos.find(address).catch(() => null);
      if (!place) continue;
      const key = keyOf(place.connection, place.repo);
      found.set(key, { address, spots: [...(found.get(key)?.spots ?? []), ...spots] });
    }
    return found;
  };

  const label = async (found: Change, address: string, spots: Spot[]) => {
    const place = await repos.find(address);
    if (!place) return;
    const files = readDiff(await repos.diff(place, found.commit!));
    const touched = spots.filter((spot) => files.some((file) => holds(spot, file)));
    const [only] = touched;
    const own = touched.length === 1 && only ? files.filter((file) => holds(only, file)) : files;
    const summary: Summary = summarize(own, only?.name ?? '', found.name);
    const data: Labeled = {
      id: found.commit!,
      name: found.name,
      at: found.at,
      commit: found.commit,
      type: summary.type,
      ...(touched.length === 1 ? { app: only!.app } : {}),
      ...(summary.type === 'update' && touched.length === 1 ? { before: summary.from, after: summary.to } : {}),
    };
    core.db.run(
      'INSERT OR REPLACE INTO git_labels (hash, time, data) VALUES (?, ?, ?)',
      found.commit!,
      found.at,
      JSON.stringify(data),
    );
    done.add(found.commit!);
  };

  const work = async () => {
    waiting = false;
    if (busy) return;
    busy = true;
    try {
      const fresh = core.items
        .all<typeof change>('change')
        .filter((one) => one.commit && one.repo && !done.has(one.commit) && one.at > Date.now() - RECENT_MS)
        .sort((a, b) => b.at - a.at)
        .slice(0, MOST_AT_ONCE);
      if (!fresh.length) return;
      let made = 0;
      const known = await spotsNow();
      for (const one of fresh) {
        const sources = core.items.one<typeof repo>('repo', one.repo!)?.from ?? [];
        const found = sources.map(({ connection, id }) => known.get(keyOf(connection, id))).find(Boolean);
        if (!found) continue;
        await label(one, found.address, found.spots);
        made++;
      }
      if (made) onNew();
    } catch (error) {
      log.debug('Commits could not be read', { reason: messageOf(error) });
    } finally {
      busy = false;
    }
  };
  return {
    look() {
      if (waiting) return;
      waiting = true;
      setTimeout(() => void work(), WAIT_MS).unref();
    },
    list: (since) =>
      core.db
        .all<{ data: string }>('SELECT data FROM git_labels WHERE time >= ? ORDER BY time DESC LIMIT 200', since)
        .map(({ data }) => JSON.parse(data) as Labeled),
  };
};
