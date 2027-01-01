import {
  app,
  type change,
  type Draft,
  firstLine,
  isRobot,
  type pullRequest,
  type repo,
  repoAddress,
} from '@labstead/sdk';
import { type Any, kept } from '../../_git/through.ts';
import { api, at, type Commit, checksOf, idOf, isStatus, type Page, type Pull, type Repository, webAt } from './api.ts';

const SHOWN = 30 * 86_400_000;
const PAGE = 100;
const MOST_REPOS = 300;
const MOST_WATCHED = 15;
const MOST_CHECKS = 15;

export const reposNow = kept(60_000, async (lab) => {
  const list: Repository[] = [];
  for (let start = 0; list.length < MOST_REPOS; ) {
    const page = await lab.get<Page<Repository>>(`${api}/repos`, { query: { start, limit: PAGE, archived: 'ACTIVE' } });
    list.push(...page.values);
    if (page.isLastPage || !page.nextPageStart) break;
    start = page.nextPageStart;
  }
  return list;
});
const watched = async (lab: Any): Promise<string[]> => {
  const [repos, apps] = await Promise.all([reposNow(lab), lab.items(app)]);
  const used = apps.flatMap(({ repo: address }) => {
    const path = address ? repoAddress(address)?.path.toLowerCase().split('/').slice(-2).join('/') : undefined;
    return path ? [path] : [];
  });
  const ids = repos.map(idOf);
  return ids
    .sort((a, b) => Number(used.includes(b.toLowerCase())) - Number(used.includes(a.toLowerCase())))
    .slice(0, MOST_WATCHED);
};

const pushed = new Map<string, number>();
let open: Map<string, number> | undefined;
export const collectRepos = async (lab: Any): Promise<Draft<typeof repo>[]> =>
  (await reposNow(lab)).map((found) => {
    const id = idOf(found);
    return {
      ...{ id, name: id, link: webAt(lab, id), private: !found.public, branch: found.defaultBranch },
      ...{ pushedAt: pushed.get(id), pulls: open?.get(id) },
    };
  });

export const collectPulls = async (lab: Any): Promise<Draft<typeof pullRequest>[]> => {
  const counts = new Map<string, number>();
  const lists = await Promise.all(
    (await watched(lab)).map(async (name) => {
      const { values } = await lab.get<Page<Pull>>(at(name, '/pull-requests'), { query: { state: 'OPEN', limit: 25 } });
      counts.set(name, values.length);
      return values.map((pull) => ({ name, pull }));
    }),
  );
  open = counts;
  return Promise.all(
    lists.flat().map(async ({ name, pull }, index) => ({
      ...{ id: `${name}#${pull.id}`, name: pull.title, state: 'pending' as const, repo: name },
      link: pull.links.self[0]?.href ?? webAt(lab, name, `/pull-requests/${pull.id}`),
      ...{ author: pull.author?.user.displayName, openedAt: pull.createdDate },
      checks: index < MOST_CHECKS ? await checksOf(lab, pull.fromRef.latestCommit) : undefined,
      ...{ branch: pull.fromRef.displayId, into: pull.toRef.displayId },
    })),
  );
};

export const collectChanges = async (lab: Any): Promise<Draft<typeof change>[]> => {
  const lists = await Promise.all(
    (await watched(lab)).map(async (name) => {
      const { values } = await lab
        .get<Page<Commit>>(at(name, '/commits'), { query: { limit: 30 } })
        .catch((error: unknown) => {
          if (isStatus(error, 404)) return { values: [] };
          throw error;
        });
      if (values[0]) pushed.set(name, values[0].committerTimestamp);
      return values.map((one): Draft<typeof change> => {
        const author = one.author.displayName ?? one.author.name;
        return {
          ...{ id: `${name}@${one.id}`, name: firstLine(one.message), link: webAt(lab, name, `/commits/${one.id}`) },
          ...{ at: one.committerTimestamp, author, automatic: isRobot(author), repo: name, commit: one.id },
        };
      });
    }),
  );
  return lists.flat().filter(({ at: time }) => time > Date.now() - SHOWN);
};
