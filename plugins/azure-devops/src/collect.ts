import { type build, type change, type Draft, firstLine, isRobot, type pullRequest, type repo } from '@labstead/sdk';
import { type Any, kept, timeOf } from '../../_git/through.ts';
import {
  ask,
  at,
  type Build,
  branchOf,
  type Commit,
  checksOf,
  idOf,
  inProject,
  isStatus,
  type List,
  type Project,
  type Pull,
  policiesOf,
  type Repository,
} from './api.ts';

const SHOWN = 30 * 86_400_000;
const MOST_PROJECTS = 15;
const MOST_WATCHED = 15;
const MOST_CHECKS = 15;

const projectsNow = kept(600_000, async (lab) =>
  (await ask<List<Project & { lastUpdateTime?: string }>>(lab, '/_apis/projects', { query: { $top: 100 } })).value
    .sort((a, b) => (timeOf(b.lastUpdateTime) ?? 0) - (timeOf(a.lastUpdateTime) ?? 0))
    .slice(0, MOST_PROJECTS),
);
const allowed = <T>(work: Promise<List<T>>): Promise<List<T>> =>
  work.catch((error: unknown) => {
    if (isStatus(error, 403, 404)) return { value: [] };
    throw error;
  });
const perProject = async <T>(lab: Any, path: string, query: Record<string, string | number>) =>
  (
    await Promise.all(
      (
        await projectsNow(lab)
      ).map(async ({ name }) => (await allowed(ask<List<T>>(lab, inProject(name, path), { query }))).value),
    )
  ).flat();
export const reposNow = kept(60_000, async (lab) =>
  (await perProject<Repository>(lab, '/git/repositories', {})).filter(({ isDisabled }) => !isDisabled),
);

const pushed = new Map<string, number>();
let open: Map<string, number> | undefined;
export const collectRepos = async (lab: Any): Promise<Draft<typeof repo>[]> =>
  (await reposNow(lab)).map((found) => {
    const id = idOf(found);
    return {
      ...{ id, name: id, link: found.webUrl, branch: branchOf(found.defaultBranch), private: true },
      ...{ pushedAt: pushed.get(id), pulls: open && (open.get(id) ?? 0) },
    };
  });

export const collectPulls = async (lab: Any): Promise<Draft<typeof pullRequest>[]> => {
  const list = await perProject<Pull>(lab, '/git/pullrequests', { 'searchCriteria.status': 'active', $top: 50 });
  const repos = new Map((await reposNow(lab)).map((found) => [found.id, found]));
  const known = list.flatMap((pull) => {
    const found = repos.get(pull.repository.id);
    return found ? [{ ...pull, repository: found }] : [];
  });
  open = new Map();
  for (const { repository } of known) open.set(idOf(repository), (open.get(idOf(repository)) ?? 0) + 1);
  return Promise.all(
    known.map(async (pull, index) => ({
      ...{ id: `${idOf(pull.repository)}#${pull.pullRequestId}`, name: pull.title, state: 'pending' as const },
      ...{ link: `${pull.repository.webUrl}/pullrequest/${pull.pullRequestId}`, repo: idOf(pull.repository) },
      ...{ author: pull.createdBy?.displayName, openedAt: timeOf(pull.creationDate) },
      checks: index < MOST_CHECKS ? checksOf(await policiesOf(lab, pull)) : undefined,
      ...{ branch: branchOf(pull.sourceRefName), into: branchOf(pull.targetRefName) },
    })),
  );
};

export const collectChanges = async (lab: Any): Promise<Draft<typeof change>[]> => {
  const lists = await Promise.all(
    (await reposNow(lab)).slice(0, MOST_WATCHED).map(async (found) => {
      const branch = branchOf(found.defaultBranch);
      if (!branch) return [];
      const name = idOf(found);
      const query = { 'searchCriteria.itemVersion.version': branch, 'searchCriteria.$top': 30 };
      const { value } = await allowed(ask<List<Commit>>(lab, at(name, '/commits'), { query }));
      const newest = timeOf(value[0]?.committer.date);
      if (newest) pushed.set(name, newest);
      return value.map(
        (one): Draft<typeof change> => ({
          ...{
            id: `${name}@${one.commitId}`,
            name: firstLine(one.comment),
            link: `${found.webUrl}/commit/${one.commitId}`,
          },
          ...{ at: timeOf(one.committer.date) ?? 0, author: one.author.name, automatic: isRobot(one.author.name) },
          ...{ repo: name, branch, commit: one.commitId },
        }),
      );
    }),
  );
  return lists.flat().filter(({ at: time }) => time > Date.now() - SHOWN);
};

const results: Record<string, [Draft<typeof build>['state'], string?]> = {
  succeeded: ['succeeded'],
  partiallySucceeded: ['succeeded', 'Partially succeeded'],
  failed: ['failed'],
  canceled: ['failed', 'Canceled'],
};
export const collectBuilds = async (lab: Any): Promise<Draft<typeof build>[]> => {
  const repos = new Map((await reposNow(lab)).map((found) => [found.id, found]));
  const list = await perProject<Build & { project?: Project }>(lab, '/build/builds', {
    ...{ $top: 20, queryOrder: 'queueTimeDescending' },
  });
  return list.flatMap((run): Draft<typeof build>[] => {
    const [state, problem] =
      run.status === 'completed'
        ? (results[run.result ?? ''] ?? ['failed'])
        : ([run.status === 'inProgress' || run.status === 'cancelling' ? 'running' : 'scheduled'] as [
            Draft<typeof build>['state'],
            string?,
          ]);
    const found = run.repository && repos.get(run.repository.id);
    const [started, ended] = [timeOf(run.startTime), timeOf(run.finishTime)];
    return [
      {
        ...{ id: `${run.project?.name ?? found?.project.name}/${run.id}`, name: run.definition.name, state, problem },
        ...{ link: run._links?.web?.href, repo: found && idOf(found), branch: branchOf(run.sourceBranch) },
        ...{ commit: run.sourceVersion, startedAt: started ?? timeOf(run.queueTime) },
        took: started && ended && ended >= started ? ended - started : undefined,
      },
    ];
  });
};
