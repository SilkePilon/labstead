import {
  type build,
  type change,
  type Draft,
  type event,
  firstLine,
  HttpError,
  isRobot,
  type pullRequest,
  type repo,
} from '@labstead/sdk';
import {
  type Any,
  at,
  type Commit,
  checksOf,
  load,
  type Pull,
  type Release,
  type Repository,
  type Run,
  timeOf,
} from './api.ts';

const DAY = 86_400_000;
const SHOWN = 30 * DAY;
const MOST_WATCHED = 10;
const MOST_PULLS = 10;

type Light = Pick<
  Repository,
  'full_name' | 'html_url' | 'default_branch' | 'private' | 'pushed_at' | 'open_issues_count'
>;
const light = (found: Repository): Light => ({
  full_name: found.full_name,
  html_url: found.html_url,
  default_branch: found.default_branch,
  private: found.private,
  pushed_at: found.pushed_at,
  open_issues_count: found.open_issues_count,
});

const named = (lab: Any) =>
  String(lab.settings.repos ?? '')
    .split(/[\s,]+/)
    .map((name) => name.replace(/^https?:\/\/[^/]+\//, '').replace(/\.git$/, ''))
    .filter((name) => /^[\w.-]+\/[\w.-]+$/.test(name));

const readRepos = async (lab: Any): Promise<Light[]> => {
  const names = named(lab);
  if (names.length) return Promise.all(names.map((name) => load(lab, at(name), { pick: light })));
  const list = await load(lab, '/user/repos', {
    query: { sort: 'pushed', per_page: 100 },
    pick: (all: Repository[]) => all.filter(({ archived, disabled }) => !archived && !disabled).map(light),
  });
  return list;
};
let known: { at: number; names: string; list: Promise<Light[]> } | undefined;
const reposNow = (lab: Any) => {
  const names = named(lab).join();
  if (!known || known.names !== names || Date.now() - known.at > 20_000) {
    const list = readRepos(lab);
    known = { at: Date.now(), names, list };
    list.catch(() => (known = undefined));
  }
  return known.list;
};
export const forget = () => {
  known = undefined;
};
const recent = async (lab: Any) =>
  (await reposNow(lab)).filter(({ pushed_at }) => (timeOf(pushed_at) ?? 0) > Date.now() - SHOWN).slice(0, MOST_WATCHED);
const allowed = async <T>(work: Promise<T[]>): Promise<T[]> =>
  work.catch((error: unknown) => {
    if (error instanceof HttpError && [403, 404, 409].includes(error.status)) return [];
    throw error;
  });

const pullsSeen = new Map<string, number>();
export const collectRepos = async (lab: Any): Promise<Draft<typeof repo>[]> =>
  (await reposNow(lab)).map((found) => {
    const pulls = found.open_issues_count === 0 ? 0 : pullsSeen.get(found.full_name);
    return {
      id: found.full_name,
      name: found.full_name,
      link: found.html_url,
      branch: found.default_branch,
      pushedAt: timeOf(found.pushed_at),
      pulls,
      issues: pulls === undefined ? undefined : Math.max(0, found.open_issues_count - pulls),
      private: found.private,
    };
  });

export const collectPulls = async (lab: Any): Promise<Draft<typeof pullRequest>[]> => {
  const repos = (await reposNow(lab)).filter(({ open_issues_count }) => open_issues_count > 0).slice(0, MOST_WATCHED);
  const lists = await Promise.all(
    repos.map(async ({ full_name }) => {
      const pulls = await allowed(
        load(lab, at(full_name, '/pulls'), {
          query: { state: 'open', per_page: 30 },
          pick: (all: Pull[]) =>
            all.map(({ number, title, html_url, user, created_at, head, base }) => ({
              ...{ number, title, html_url, user: user?.login, created_at },
              ...{ sha: head.sha, branch: head.ref, into: base.ref },
            })),
        }),
      );
      pullsSeen.set(full_name, pulls.length);
      return Promise.all(
        pulls.map(async (pull, index) => ({
          id: `${full_name}#${pull.number}`,
          name: pull.title,
          link: pull.html_url,
          state: 'pending' as const,
          repo: full_name,
          author: pull.user,
          openedAt: timeOf(pull.created_at),
          checks: index < MOST_PULLS ? await checksOf(lab, full_name, pull.sha) : undefined,
          branch: pull.branch,
          into: pull.into,
        })),
      );
    }),
  );
  return lists.flat();
};

export const collectChanges = async (lab: Any): Promise<Draft<typeof change>[]> => {
  const since = Date.now() - SHOWN;
  const lists = await Promise.all(
    (await recent(lab)).map(({ full_name, default_branch }) =>
      allowed(
        load(lab, at(full_name, '/commits'), {
          query: { per_page: 30 },
          pick: (all: Commit[]) => all.map((found) => changeOf(full_name, default_branch, found)),
        }),
      ),
    ),
  );
  return lists.flat().filter(({ at: time }) => time > since);
};
const changeOf = (
  repository: string,
  branch: string,
  { sha, html_url, commit, author }: Commit,
): Draft<typeof change> => ({
  id: `${repository}@${sha}`,
  name: firstLine(commit.message),
  link: html_url,
  at: timeOf(commit.committer?.date) ?? 0,
  author: commit.author?.name,
  automatic: author?.type === 'Bot' || isRobot(commit.author?.name),
  repo: repository,
  branch,
  commit: sha,
});

const problems: Record<string, string> = {
  cancelled: 'Canceled',
  timed_out: 'Timed out',
  startup_failure: 'Invalid workflow file',
  action_required: 'Approval required',
};
export const buildOf = (repository: string, run: Run): Draft<typeof build> | undefined => {
  const done = run.status === 'completed';
  if (done && (run.conclusion === 'skipped' || run.conclusion === 'stale')) return undefined;
  const good = run.conclusion === 'success' || run.conclusion === 'neutral';
  const started = timeOf(run.run_started_at ?? run.created_at);
  const ended = timeOf(run.updated_at);
  return {
    id: `${repository}/${run.id}`,
    name: run.display_title || run.name || 'Workflow',
    link: run.html_url,
    state: done ? (good ? 'succeeded' : 'failed') : run.status === 'in_progress' ? 'running' : 'scheduled',
    repo: repository,
    branch: run.head_branch ?? undefined,
    commit: run.head_sha,
    startedAt: started,
    took: done && started && ended && ended >= started ? ended - started : undefined,
    problem: done ? problems[run.conclusion ?? ''] : undefined,
  };
};
export const collectBuilds = async (lab: Any): Promise<Draft<typeof build>[]> => {
  const lists = await Promise.all(
    (await recent(lab)).map(({ full_name }) =>
      allowed(
        load(lab, at(full_name, '/actions/runs'), {
          query: { per_page: 10, exclude_pull_requests: 'true' },
          pick: ({ workflow_runs }: { workflow_runs: Run[] }) =>
            workflow_runs.map((run) => buildOf(full_name, run)).filter((run) => run !== undefined),
        }),
      ),
    ),
  );
  return lists.flat();
};

export const collectReleases = async (lab: Any): Promise<Draft<typeof event>[]> => {
  const since = Date.now() - SHOWN;
  const lists = await Promise.all(
    (await recent(lab)).map(({ full_name }) =>
      allowed(
        load(lab, at(full_name, '/releases'), {
          query: { per_page: 5 },
          pick: (all: Release[]) =>
            all
              .filter(({ draft }) => !draft)
              .map((release) => ({
                id: `${full_name}/release/${release.id}`,
                name: `${full_name.split('/').at(-1)} ${release.tag_name}`,
                link: release.html_url,
                at: timeOf(release.published_at) ?? 0,
                type: 'other' as const,
                reason: 'Release published',
                level: 'info' as const,
              })),
        }),
      ),
    ),
  );
  return lists.flat().filter(({ at: time }) => time > since);
};
