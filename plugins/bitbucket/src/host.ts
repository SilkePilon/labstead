import { type GitHost, type GitPull, type GitPulls, repoAddress } from '@labstead/sdk';
import { type Any, OWN_BRANCH, type Place, renew, throughGit } from '../../_git/through.ts';
import {
  ask,
  at,
  type Check,
  checksOf,
  explain,
  isStatus,
  or,
  type Page,
  type Pull,
  type Repository,
  type Status,
} from './api.ts';

const hosts = ['bitbucket.org', 'www.bitbucket.org', 'altssh.bitbucket.org'];
const MERGE_ROUNDS = 12;
const places = new Map<string, Promise<Place>>();

const placeFrom = (lab: Any, { full_name, links }: Repository): Place => {
  const clone = new URL(
    links.clone.find(({ name }) => name === 'https')?.href ?? `https://bitbucket.org/${full_name}.git`,
  );
  return {
    path: clone.pathname.slice(1),
    server: { address: clone.origin, user: 'x-token-auth', password: lab.secret('token') },
    commit: (id) => `${links.html.href}/commits/${id}`,
  };
};
const placeOf = (lab: Any, repo: string): Promise<Place> => {
  let place = places.get(repo);
  if (!place) {
    place = ask<Repository>(lab, at(repo)).then((found) => placeFrom(lab, found));
    places.set(repo, place);
    place.catch(() => places.delete(repo));
  }
  return place;
};

const find: GitHost<Any>['find'] = async (lab, { address }) => {
  const asked = repoAddress(address);
  const repo = asked?.path.split('/').slice(0, 2).join('/');
  const own = repoAddress(`${lab.config.address}/x`)?.host;
  if (!asked || !repo?.includes('/') || ![...hosts, own].includes(asked.host)) return null;
  const found = await or(ask<Repository>(lab, at(repo)), null, 404);
  if (!found) return null;
  const { path, server } = await placeOf(lab, found.full_name);
  return {
    repo: found.full_name,
    branch: found.mainbranch?.name ?? 'main',
    link: found.links.html.href,
    writes: await lab.repo.writes({ repo: path, ...(server ? { server } : {}) }),
    sure: true,
  };
};

const readPull = (lab: Any, repo: string, id: string) => ask<Pull>(lab, at(repo, `/pullrequests/${Number(id)}`));

const propose: GitPulls<Any>['propose'] = async (lab, { repo, branch, into, title, text }) => {
  try {
    const made = await ask<Pull>(lab, at(repo, '/pullrequests'), {
      method: 'POST',
      json: {
        ...{ title, description: text, close_source_branch: true },
        source: { branch: { name: branch } },
        destination: { branch: { name: into } },
      },
    });
    return { id: String(made.id), link: made.links.html.href };
  } catch (error) {
    throw explain(error);
  }
};

const whys: Record<string, string> = {
  pullrequest_state_check: 'This pull request is a draft',
  current_user_permission_check: 'The token may not merge',
  standard_merge_check: 'A merge check is not met',
  custom_pre_merge_check: 'A merge check is not met',
  custom_on_merge_check: 'A merge check is not met',
  merge_queue_check: 'The merge queue does not accept it now',
};
const mergesOf = (checks: Check[]): Pick<GitPull, 'merges' | 'why'> => {
  const git = checks.find(({ type }) => type === 'git_mergeability_check');
  if (git?.status === 'FAILED') return { merges: 'conflict', why: 'The files changed in the meantime' };
  const stop = checks.find(({ blocking }) => blocking);
  if (stop) return { merges: 'blocked', why: whys[stop.type] ?? 'Bitbucket does not allow the merge yet' };
  return { merges: git && git.status !== 'PASSED' ? 'unknown' : 'yes' };
};
const states = { OPEN: 'open', MERGED: 'merged', DECLINED: 'closed', SUPERSEDED: 'closed' } as const;
const fullCommit = async (lab: Any, repo: string, hash: string | undefined) => {
  if (!hash || hash.length >= 40) return hash;
  return (await ask<{ hash: string }>(lab, at(repo, `/commit/${hash}`))).hash;
};

const pull: GitPulls<Any>['pull'] = async (lab, { repo, id }) => {
  const found = await readPull(lab, repo, id);
  const state = states[found.state];
  const open = state === 'open';
  const [statuses, checks] = open
    ? await Promise.all([
        ask<Page<Status>>(lab, at(repo, `/pullrequests/${found.id}/statuses`), { query: { pagelen: 50 } }),
        ask<{ values: Check[] }>(lab, at(repo, `/pullrequests/${found.id}/mergeability/checks`)),
      ])
    : [undefined, undefined];
  return {
    ...{ id, title: found.title, link: found.links.html.href, state },
    ...{ branch: found.source.branch.name, into: found.destination.branch.name },
    commit: state === 'merged' ? await fullCommit(lab, repo, found.merge_commit?.hash) : undefined,
    checks: statuses && checksOf(statuses.values),
    ...(checks ? mergesOf(checks.values) : { merges: 'unknown' as const }),
  };
};

const merge: GitPulls<Any>['merge'] = async (lab, { repo, id }) => {
  const found = await readPull(lab, repo, id);
  const strategy = found.destination.branch.default_merge_strategy;
  try {
    await ask<Pull | null>(lab, at(repo, `/pullrequests/${found.id}/merge`), {
      method: 'POST',
      json: {
        type: 'pullrequest_merge_parameters',
        close_source_branch: found.source.branch.name.startsWith(OWN_BRANCH),
        ...(strategy ? { merge_strategy: strategy } : {}),
      },
      timeout: '60s',
    });
  } catch (error) {
    throw isStatus(error, 409) ? new Error('The files changed in the meantime') : explain(error);
  }
  for (let round = 1; round <= MERGE_ROUNDS; round++) {
    const now = await readPull(lab, repo, id);
    const commit = await fullCommit(lab, repo, now.merge_commit?.hash);
    if (now.state === 'MERGED' && commit) {
      await renew(lab, await placeOf(lab, repo));
      return { commit };
    }
    await lab.sleep(round * 250);
  }
  throw new Error('Bitbucket has not finished the merge yet');
};

const close: GitPulls<Any>['close'] = async (lab, { repo, id }) => {
  try {
    const { source } = await ask<Pull>(lab, at(repo, `/pullrequests/${Number(id)}/decline`), { method: 'POST' });
    const { name } = source.branch;
    if (!name.startsWith(OWN_BRANCH) || (source.repository && source.repository.full_name !== repo)) return;
    await ask(lab, at(repo, `/refs/branches/${encodeURIComponent(name)}`), { method: 'DELETE', ok: [404] });
    await renew(lab, await placeOf(lab, repo));
  } catch (error) {
    throw explain(error);
  }
};

export const pulls: GitPulls<Any> = { propose, pull, merge, close };
export const host: GitHost<Any> = { on: ['repo'], find, ...throughGit(placeOf), pulls, folders: ['.bitbucket'] };
