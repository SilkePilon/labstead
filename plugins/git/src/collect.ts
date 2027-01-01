import { app, type change, type Draft, isSameServer, type repo, repoAddress } from '@labstead/sdk';
import type { Any } from '../../_git/through.ts';
import { host, linkOf, ownPlace } from './host.ts';

const SHOWN = 30 * 86_400_000;
const MOST = 50;
const PER_REPO = 30;
const AT_ONCE = 3;

export const pathsOf = async (lab: Any): Promise<string[]> => {
  const own = ownPlace(lab);
  const typed = String(lab.settings.repos ?? '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((text) => repoAddress(text)?.path ?? text.replace(/^\/+|\/+$|\.git$/g, ''));
  const apps = await lab.items(app);
  const used = apps.flatMap(({ repo: address }) => {
    const found = address ? repoAddress(address) : undefined;
    return found && own && isSameServer(found, own) ? [found.path] : [];
  });
  return [...new Set([...(own?.path ? [own.path] : []), ...typed, ...used])].slice(0, MOST);
};

const inTurn = async <T, R>(list: T[], run: (one: T) => Promise<R>): Promise<R[]> => {
  const results: R[] = [];
  for (let at = 0; at < list.length; at += AT_ONCE)
    results.push(...(await Promise.all(list.slice(at, at + AT_ONCE).map(run))));
  return results;
};

interface Seen {
  commit: string;
  branch: string;
  repo: Draft<typeof repo>;
  changes: Draft<typeof change>[];
}
const seen = new Map<string, Seen>();

const look = async (lab: Any, path: string): Promise<Seen | undefined> => {
  const found = await lab.repo.look({ repo: path }).catch((error: unknown) => {
    lab.log(`${path} cannot be read`, error);
    return null;
  });
  if (!found) return undefined;
  const before = seen.get(path);
  if (before && before.commit === (found.commit ?? '') && before.branch === found.branch) return before;
  const commits = found.empty ? [] : await host.commits(lab, { repo: path, ref: found.branch, limit: PER_REPO });
  const link = linkOf(lab, path);
  const fresh: Seen = {
    commit: found.commit ?? '',
    branch: found.branch,
    repo: { id: path, name: path, branch: found.branch, pushedAt: commits[0]?.time, ...(link ? { link } : {}) },
    changes: commits.map((one) => ({
      ...{ id: `${path}@${one.id}`, name: one.title, at: one.time, author: one.author, automatic: one.automatic },
      ...{ repo: path, branch: found.branch, commit: one.id },
      ...(one.link ? { link: one.link } : {}),
    })),
  };
  seen.set(path, fresh);
  return fresh;
};

export const collectRepos = async (lab: Any) => {
  const found = (await inTurn(await pathsOf(lab), (path) => look(lab, path))).filter((one) => one !== undefined);
  const since = Date.now() - SHOWN;
  return {
    repo: found.map((one) => one.repo),
    change: found.flatMap(({ changes }) => changes).filter(({ at }) => at > since),
  };
};
