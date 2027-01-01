import { type GitHost, type GitPull, type GitPulls, HttpError, mayBeSameHost, repoAddress } from '@labstead/sdk';
import { type Any, authorOf, kept, OWN_BRANCH, type Place, renew, throughGit } from '../../_git/through.ts';
import {
  api,
  at,
  branchesAt,
  checksOf,
  explain,
  idOf,
  isStatus,
  type Mergeable,
  type Pull,
  type Repository,
  webAt,
} from './api.ts';

const placeOf = async (lab: Any, repo: string): Promise<Place> => {
  const folder = repoAddress(`${lab.config.address}/x`)!.path.replace(/\/?x$/, '');
  return {
    path: `${folder ? `${folder}/` : ''}scm/${repo.toLowerCase()}`,
    commit: (id) => webAt(lab, repo, `/commits/${id}`),
  };
};

interface User {
  displayName: string;
  emailAddress?: string;
}
const ownUser = kept(3_600_000, async (lab) => {
  const answer = await lab.fetch(`${api}/application-properties`);
  const name = answer.headers['x-auserslug'] ?? answer.headers['x-ausername'];
  if (!name) return undefined;
  return lab.get<User>(`${api}/users/${name}`).catch(() => undefined);
});
const whoOf: Parameters<typeof throughGit>[1] = async (lab, given) => {
  const user = lab.settings.email ? undefined : await ownUser(lab).catch(() => undefined);
  return user?.emailAddress ? { name: user.displayName, email: user.emailAddress } : authorOf(lab, given);
};

const find: GitHost<Any>['find'] = async (lab, { address }) => {
  const [asked, own] = [repoAddress(address), repoAddress(`${lab.config.address}/x`)];
  if (!asked || !own || !mayBeSameHost(asked.host, own.host)) return null;
  const [, project, slug] =
    /(?:^|\/)(?:projects|users)\/([^/]+)\/repos\/([^/]+)/.exec(asked.path) ??
    /(?:^|\/)([^/]+)\/([^/]+)$/.exec(asked.path) ??
    [];
  if (!project || !slug) return null;
  const key = /(?:^|\/)users\//.test(asked.path) ? `~${project}` : project;
  const found = await lab.get<Repository>(at(`${key}/${slug}`)).catch((error: unknown) => {
    if (isStatus(error, 404)) return null;
    throw error;
  });
  if (!found) return null;
  const repo = idOf(found);
  const hosts = (found.links.clone ?? []).map(({ href }) => repoAddress(href)?.host);
  const sure = asked.host === own.host || hosts.includes(asked.host);
  const { path } = await placeOf(lab, repo);
  const seen = await lab.repo.look({ repo: path });
  return {
    ...{ repo, branch: seen?.branch ?? found.defaultBranch ?? 'main', link: webAt(lab, repo), sure },
    writes: !found.archived && (await lab.repo.writes({ repo: path })),
  };
};

const readPull = (lab: Any, repo: string, id: string) => lab.get<Pull>(at(repo, `/pull-requests/${Number(id)}`));

const propose: GitPulls<Any>['propose'] = async (lab, { repo, branch, into, title, text }) => {
  const [key, slug] = repo.split('/');
  const repository = { slug, project: { key } };
  try {
    const made = await lab.post<Pull>(at(repo, '/pull-requests'), {
      ...{ title, description: text },
      fromRef: { id: `refs/heads/${branch}`, repository },
      toRef: { id: `refs/heads/${into}`, repository },
    });
    return { id: String(made.id), link: made.links.self[0]?.href ?? webAt(lab, repo, `/pull-requests/${made.id}`) };
  } catch (error) {
    throw explain(error);
  }
};

const mergesOf = ({ conflicted, outcome, vetoes = [] }: Mergeable): Pick<GitPull, 'merges' | 'why'> => {
  if (conflicted || outcome === 'CONFLICTED') return { merges: 'conflict', why: 'The files changed in the meantime' };
  if (vetoes.length) return { merges: 'blocked', why: vetoes[0]!.summaryMessage };
  return { merges: outcome === 'UNKNOWN' ? 'unknown' : 'yes' };
};
const states = { OPEN: 'open', MERGED: 'merged', DECLINED: 'closed' } as const;

const pull: GitPulls<Any>['pull'] = async (lab, { repo, id }) => {
  const found = await readPull(lab, repo, id);
  const open = found.state === 'OPEN';
  const [merges, checks] = open
    ? await Promise.all([
        lab.get<Mergeable>(at(repo, `/pull-requests/${found.id}/merge`)),
        checksOf(lab, found.fromRef.latestCommit),
      ])
    : [undefined, undefined];
  return {
    ...{ id, title: found.title, state: states[found.state], checks },
    link: found.links.self[0]?.href ?? webAt(lab, repo, `/pull-requests/${found.id}`),
    ...{ branch: found.fromRef.displayId, into: found.toRef.displayId },
    commit: found.state === 'MERGED' ? found.properties?.mergeCommit?.id : undefined,
    ...(merges ? mergesOf(merges) : { merges: 'unknown' as const }),
  };
};

const removeBranch = async (lab: Any, repo: string, { fromRef }: Pull) => {
  if (!fromRef.displayId.startsWith(OWN_BRANCH)) return;
  if (fromRef.repository && idOf(fromRef.repository) !== repo) return;
  await lab.delete(branchesAt(repo), { json: { name: fromRef.id, dryRun: false } }).catch((error: unknown) => {
    lab.log('The branch was not removed', fromRef.displayId, error);
  });
};
const merge: GitPulls<Any>['merge'] = async (lab, { repo, id }) => {
  const { version, toRef } = await readPull(lab, repo, id);
  try {
    const merged = await lab.post<Pull>(
      at(repo, `/pull-requests/${Number(id)}/merge`),
      { version },
      { query: { version }, timeout: '60s' },
    );
    await removeBranch(lab, repo, merged);
    const place = await placeOf(lab, repo);
    const { path } = place;
    await renew(lab, place);
    const commit = merged.properties?.mergeCommit?.id ?? (await headOf(lab, path, toRef.displayId));
    if (!commit) throw new Error('Bitbucket does not name the commit of the merge');
    return { commit };
  } catch (error) {
    if (error instanceof HttpError && /token/i.test(error.text) && isStatus(error, 401, 403))
      throw new Error('A token of a project or repository cannot merge. Use a token of a user');
    throw explain(error);
  }
};
const headOf = async (lab: Any, repo: string, branch: string) =>
  (await lab.repo.commits({ repo, ref: branch, limit: 1 }))[0]?.id;

const close: GitPulls<Any>['close'] = async (lab, { repo, id }) => {
  const found = await readPull(lab, repo, id);
  const { version } = found;
  try {
    await lab.post(at(repo, `/pull-requests/${found.id}/decline`), { version }, { query: { version } });
  } catch (error) {
    throw explain(error);
  }
  await removeBranch(lab, repo, found);
  await renew(lab, await placeOf(lab, repo));
};

export const pulls: GitPulls<Any> = { propose, pull, merge, close };
export const host: GitHost<Any> = {
  on: ['repo'],
  find,
  ...throughGit(placeOf, whoOf),
  pulls,
  folders: ['.bitbucket-server'],
};
