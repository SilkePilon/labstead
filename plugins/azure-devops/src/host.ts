import { type GitHost, type GitPull, type GitPulls, repoAddress } from '@labstead/sdk';
import { type Any, authorOf, kept, OWN_BRANCH, type Place, renew, throughGit } from '../../_git/through.ts';
import {
  ask,
  at,
  branchOf,
  checksOf,
  type Evaluation,
  explain,
  idOf,
  isStatus,
  type Pull,
  policiesOf,
  type Repository,
} from './api.ts';

const ROUNDS = 12;
const places = new Map<string, Promise<Place>>();
const placeFrom = ({ remoteUrl, webUrl }: Repository): Place => ({
  path: new URL(remoteUrl).pathname.slice(1),
  server: { address: new URL(remoteUrl).origin },
  commit: (id) => `${webUrl}/commit/${id}`,
});
const placeOf = (lab: Any, repo: string): Promise<Place> => {
  let place = places.get(repo);
  if (!place) {
    place = ask<Repository>(lab, at(repo)).then(placeFrom);
    places.set(repo, place);
    place.catch(() => places.delete(repo));
  }
  return place;
};

interface Self {
  authenticatedUser: { providerDisplayName?: string; properties?: { Account?: { $value?: string } } };
}
export const selfOf = kept(3_600_000, async (lab) => {
  const { authenticatedUser: user } = await ask<Self>(lab, '/_apis/connectionData');
  return { name: user.providerDisplayName, email: user.properties?.Account?.$value };
});
const whoOf: Parameters<typeof throughGit>[1] = async (lab, given) => {
  const self = lab.settings.email ? undefined : await selfOf(lab).catch(() => undefined);
  return self?.name && self.email?.includes('@') ? { name: self.name, email: self.email } : authorOf(lab, given);
};

const plain = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};
export const readPath = (address: string): { place: string; project: string; name: string } | undefined => {
  const asked = repoAddress(address);
  if (!asked) return undefined;
  const names = asked.path.split('/').map(plain);
  const host = asked.host.replace(/^(?:vs-)?ssh\./, '');
  const old = /^([^.]+)\.visualstudio\.com$/.exec(host)?.[1];
  const mark = names.indexOf('_git');
  if (mark < 0) {
    const [version, organization, project, name] = names;
    if (!/^v\d$/.test(version ?? '') || !name) return undefined;
    return { place: `dev.azure.com/${organization}`.toLowerCase(), project: project!, name };
  }
  const name = names.slice(mark + 1).filter((one) => !/^_(?:optimized|full)$/.test(one))[0];
  if (!name) return undefined;
  const before = names.slice(0, mark);
  if (old) {
    const own = before.filter((one) => one.toLowerCase() !== 'defaultcollection');
    return { place: `dev.azure.com/${old}`.toLowerCase(), project: own[0] ?? name, name };
  }
  const depth = host === 'dev.azure.com' ? 1 : before[0]?.toLowerCase() === 'tfs' ? 2 : 1;
  const project = before[depth] ?? name;
  const port = asked.port ? `:${asked.port}` : '';
  return { place: [host + port, ...before.slice(0, depth)].join('/').toLowerCase(), project, name };
};
const ownPlace = (lab: Any) => {
  const own = repoAddress(`${String(lab.config.address).replace(/\/+$/, '')}/x`);
  const host = /^([^.]+)\.visualstudio\.com$/.exec(own?.host ?? '')?.[1];
  if (host) return `dev.azure.com/${host}`;
  const path = own?.path.split('/').slice(0, -1).map(plain) ?? [];
  return [`${own?.host}${own?.port ? `:${own.port}` : ''}`, ...path].join('/').toLowerCase();
};

const find: GitHost<Any>['find'] = async (lab, { address }) => {
  const asked = readPath(address);
  if (!asked || asked.place !== ownPlace(lab)) return null;
  const found = await ask<Repository>(lab, at(`${asked.project}/${asked.name}`)).catch((error: unknown) => {
    if (isStatus(error, 404)) return null;
    throw error;
  });
  if (!found) return null;
  const { path, server } = placeFrom(found);
  return {
    ...{ repo: idOf(found), branch: branchOf(found.defaultBranch) ?? 'main', link: found.webUrl, sure: true },
    writes: !found.isDisabled && (await lab.repo.writes({ repo: path, server: withKey(lab, server) })),
  };
};
const withKey = (lab: Any, server: Place['server']) => server && { ...server, password: lab.secret('token') };
const keyedPlace = async (lab: Any, repo: string): Promise<Place> => {
  const place = await placeOf(lab, repo);
  const server = withKey(lab, place.server);
  return { ...place, ...(server ? { server } : {}) };
};

const pullAt = (repo: string, id: string | number) => at(repo, `/pullrequests/${Number(id)}`);
const linkOf = ({ repository, pullRequestId }: Pull) => `${repository.webUrl}/pullrequest/${pullRequestId}`;

const propose: GitPulls<Any>['propose'] = async (lab, { repo, branch, into, title, text }) => {
  try {
    const made = await ask<Pull>(lab, at(repo, '/pullrequests'), {
      method: 'POST',
      json: {
        ...{ sourceRefName: `refs/heads/${branch}`, targetRefName: `refs/heads/${into}` },
        ...{ title, description: text },
      },
    });
    return { id: String(made.pullRequestId), link: linkOf(made) };
  } catch (error) {
    throw explain(error);
  }
};

const waiting: Record<string, string> = {
  'Minimum number of reviewers': 'A review is required',
  'Required reviewers': 'A review is required',
  'Comment requirements': 'Open comments have to be resolved',
  'Work item linking': 'A linked work item is required',
  Build: 'A build has to succeed first',
  Status: 'A status check has to succeed first',
};
const mergesOf = ({ mergeStatus, isDraft }: Pull, policies: Evaluation[]): Pick<GitPull, 'merges' | 'why'> => {
  if (mergeStatus === 'conflicts') return { merges: 'conflict', why: 'The files changed in the meantime' };
  if (isDraft) return { merges: 'blocked', why: 'This pull request is a draft' };
  const stop = policies.find(({ status, configuration }) => configuration.isBlocking && status !== 'approved');
  if (stop) {
    const { displayName } = stop.configuration.type;
    return { merges: 'blocked', why: waiting[displayName] ?? `The policy "${displayName}" is not met` };
  }
  if (mergeStatus === 'rejectedByPolicy') return { merges: 'blocked', why: 'A branch policy does not allow the merge' };
  if (mergeStatus === 'failure') return { merges: 'blocked', why: 'Azure DevOps could not prepare the merge' };
  return { merges: mergeStatus === 'succeeded' ? 'yes' : 'unknown' };
};
const states = { active: 'open', notSet: 'open', completed: 'merged', abandoned: 'closed' } as const;
const readPull = async (lab: Any, repo: string, id: string) => {
  let found = await ask<Pull>(lab, pullAt(repo, id));
  const isBusy = () => found.status === 'active' && ['notSet', 'queued', undefined].includes(found.mergeStatus);
  for (let round = 1; isBusy() && round <= 6; round++) {
    await lab.sleep(round * 300);
    found = await ask<Pull>(lab, pullAt(repo, id));
  }
  return found;
};

const pull: GitPulls<Any>['pull'] = async (lab, { repo, id }) => {
  const found = await readPull(lab, repo, id);
  const state = states[found.status];
  const policies = state === 'open' ? await policiesOf(lab, found) : [];
  return {
    ...{ id, title: found.title, link: linkOf(found), state },
    ...{ branch: branchOf(found.sourceRefName)!, into: branchOf(found.targetRefName)! },
    commit: state === 'merged' ? found.lastMergeCommit?.commitId : undefined,
    checks: checksOf(policies),
    ...(state === 'open' ? mergesOf(found, policies) : { merges: 'unknown' as const }),
  };
};

const merge: GitPulls<Any>['merge'] = async (lab, { repo, id }) => {
  const found = await readPull(lab, repo, id);
  const { merges, why } = mergesOf(found, await policiesOf(lab, found));
  if (merges === 'conflict' || merges === 'blocked') throw new Error(why);
  try {
    let now = await ask<Pull>(lab, pullAt(repo, id), {
      method: 'PATCH',
      json: {
        status: 'completed',
        lastMergeSourceCommit: found.lastMergeSourceCommit,
        completionOptions: { deleteSourceBranch: branchOf(found.sourceRefName)!.startsWith(OWN_BRANCH) },
      },
    });
    for (let round = 1; now.status === 'active' && round <= ROUNDS; round++) {
      await lab.sleep(round * 250);
      now = await ask<Pull>(lab, pullAt(repo, id));
      const stopped = mergesOf(now, []);
      if (stopped.merges === 'conflict' || stopped.merges === 'blocked') throw new Error(stopped.why);
    }
    const commit = now.lastMergeCommit?.commitId;
    if (now.status !== 'completed' || !commit) throw new Error('Azure DevOps has not finished the merge yet');
    await renew(lab, await keyedPlace(lab, repo));
    return { commit };
  } catch (error) {
    throw explain(error);
  }
};

const close: GitPulls<Any>['close'] = async (lab, { repo, id }) => {
  try {
    const found = await ask<Pull>(lab, pullAt(repo, id), { method: 'PATCH', json: { status: 'abandoned' } });
    if (!branchOf(found.sourceRefName)!.startsWith(OWN_BRANCH) || found.forkSource) return;
    const oldObjectId = found.lastMergeSourceCommit?.commitId;
    if (!oldObjectId) return;
    await ask(lab, at(repo, '/refs'), {
      method: 'POST',
      json: [{ name: found.sourceRefName, oldObjectId, newObjectId: '0'.repeat(40) }],
    });
    await renew(lab, await keyedPlace(lab, repo));
  } catch (error) {
    throw explain(error);
  }
};

export const pulls: GitPulls<Any> = { propose, pull, merge, close };
export const host: GitHost<Any> = { on: ['repo'], find, ...throughGit(keyedPlace, whoOf), pulls, folders: ['.azure'] };
