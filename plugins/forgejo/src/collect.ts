import {
  type build,
  type change,
  type Draft,
  type event,
  firstLine,
  isRobot,
  type pullRequest,
  type repo,
} from '@labstead/sdk';
import {
  type Any,
  at,
  type Commit,
  checksOf,
  type Pull,
  type Release,
  type Repository,
  type Run,
  timeOf,
} from './api.ts';

const DAY = 86_400_000;
const PAGE = 50;
const MOST_REPOS = 200;
const MOST_WATCHED = 15;
const MOST_WITH_CHECKS = 20;

const readRepos = async (lab: Any) => {
  const list: Repository[] = [];
  for (let page = 1; list.length < MOST_REPOS; page++) {
    const found = await lab.get<Repository[]>('/api/v1/user/repos', { query: { page, limit: PAGE } });
    list.push(...found);
    if (found.length < PAGE) break;
  }
  return list
    .filter(({ archived }) => !archived)
    .sort((a, b) => (timeOf(b.updated_at) ?? 0) - (timeOf(a.updated_at) ?? 0));
};

let known: { at: number; list: Promise<Repository[]> } | undefined;
const reposNow = (lab: Any) => {
  if (!known || Date.now() - known.at > 20_000) {
    const list = readRepos(lab);
    known = { at: Date.now(), list };
    list.catch(() => (known = undefined));
  }
  return known.list;
};

export const collectRepos = async (lab: Any): Promise<Draft<typeof repo>[]> =>
  (await reposNow(lab)).map((found) => ({
    id: found.full_name,
    name: found.full_name,
    link: found.html_url,
    branch: found.default_branch || undefined,
    pushedAt: timeOf(found.updated_at),
    pulls: found.open_pr_counter,
    issues: found.open_issues_count,
    private: found.private,
  }));

export const collectPulls = async (lab: Any): Promise<Draft<typeof pullRequest>[]> => {
  const repos = (await reposNow(lab)).filter(({ open_pr_counter }) => open_pr_counter !== 0);
  const lists = await Promise.all(
    repos.slice(0, MOST_WITH_CHECKS).map(async ({ full_name }) => {
      const pulls = await lab.get<(Pull | null)[]>(at(full_name, '/pulls'), { query: { state: 'open', limit: 20 } });
      return Promise.all(
        pulls
          .filter((pull) => pull !== null)
          .map(async (pull) => ({
            id: `${full_name}#${pull.number}`,
            name: pull.title,
            link: pull.html_url,
            state: 'pending' as const,
            repo: full_name,
            author: pull.user?.login,
            openedAt: timeOf(pull.created_at),
            checks: await checksOf(lab, full_name, pull.head.sha),
            branch: pull.head.ref,
            into: pull.base.ref,
          })),
      );
    }),
  );
  return lists.flat();
};

const commitsSeen = new Map<string, { updated: string; list: Draft<typeof change>[] }>();
export const collectChanges = async (lab: Any): Promise<Draft<typeof change>[]> => {
  const since = Date.now() - 30 * DAY;
  const repos = (await reposNow(lab)).filter((found) => !found.empty && (timeOf(found.updated_at) ?? 0) > since);
  const lists = await Promise.all(
    repos.slice(0, MOST_WATCHED).map(async ({ full_name, default_branch, updated_at }) => {
      const before = commitsSeen.get(full_name);
      if (before?.updated === updated_at) return before.list;
      const commits = await lab.get<Commit[]>(at(full_name, '/commits'), {
        query: { sha: default_branch, limit: 30, stat: false, files: false, verification: false },
      });
      const list = commits.map((found) => changeOf(full_name, default_branch, found));
      commitsSeen.set(full_name, { updated: updated_at, list });
      return list;
    }),
  );
  return lists.flat().filter(({ at: time }) => time > since);
};
const changeOf = (repository: string, branch: string, { sha, html_url, commit }: Commit): Draft<typeof change> => ({
  id: `${repository}@${sha}`,
  name: firstLine(commit.message),
  link: html_url,
  at: timeOf(commit.committer.date) ?? 0,
  author: commit.author.name,
  automatic: isRobot(commit.author.name),
  repo: repository,
  branch,
  commit: sha,
});

const ended: Record<string, Draft<typeof build>['state']> = {
  success: 'succeeded',
  failure: 'failed',
  cancelled: 'failed',
  timed_out: 'failed',
};
const waiting = new Set(['waiting', 'blocked', 'queued', 'pending', 'requested', 'action_required']);
export const buildOf = (repository: string, run: Run): Draft<typeof build> | undefined => {
  const word = run.conclusion || run.status;
  const state =
    ended[word] ??
    (waiting.has(word) ? 'scheduled' : word === 'running' || word === 'in_progress' ? 'running' : undefined);
  if (!state) return undefined;
  const started = timeOf(run.started ?? run.started_at);
  const stopped = timeOf(run.stopped ?? run.completed_at);
  const file = (run.workflow_id ?? run.path ?? '').replace(/@.*$/, '').split('/').at(-1)!;
  const title = run.title ?? run.display_title ?? file;
  return {
    id: `${repository}/${run.id}`,
    name: title || file,
    link: run.html_url,
    state,
    repo: repository,
    branch: run.head_branch ?? run.prettyref,
    commit: run.commit_sha ?? run.head_sha,
    startedAt: started ?? timeOf(run.created),
    took: started && stopped && stopped >= started ? stopped - started : undefined,
    problem: word === 'cancelled' ? 'Canceled' : word === 'timed_out' ? 'Timed out' : undefined,
  };
};
export const collectBuilds = async (lab: Any): Promise<Draft<typeof build>[]> => {
  const repos = (await reposNow(lab)).filter(({ has_actions }) => has_actions !== false).slice(0, MOST_WATCHED);
  const lists = await Promise.all(
    repos.map(async ({ full_name }) => {
      const { workflow_runs } = await lab.get<{ workflow_runs?: Run[] | null }>(at(full_name, '/actions/runs'), {
        query: { limit: 10 },
        ok: [404],
      });
      return (workflow_runs ?? []).map((run) => buildOf(full_name, run)).filter((run) => run !== undefined);
    }),
  );
  return lists.flat();
};

export const collectReleases = async (lab: Any): Promise<Draft<typeof event>[]> => {
  const since = Date.now() - 30 * DAY;
  const repos = (await reposNow(lab)).filter(({ release_counter }) => release_counter).slice(0, MOST_WATCHED);
  const lists = await Promise.all(
    repos.map(async ({ full_name }) => {
      const releases = await lab.get<Release[]>(at(full_name, '/releases'), { query: { limit: 5, draft: false } });
      return releases.map((release) => ({
        id: `${full_name}/release/${release.id}`,
        name: `${full_name.split('/').at(-1)} ${release.tag_name}`,
        link: release.html_url,
        at: timeOf(release.published_at) ?? 0,
        type: 'other' as const,
        reason: 'Release published',
        level: 'info' as const,
      }));
    }),
  );
  return lists.flat().filter(({ at: time }) => time > since);
};
export const forget = () => {
  known = undefined;
};
