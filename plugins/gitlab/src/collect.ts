import { type build, type change, type Draft, type event, isRobot, type pullRequest, type repo } from '@labstead/sdk';
import {
  type Any,
  at,
  type Commit,
  checksOf,
  has,
  type MergeRequest,
  type Pipeline,
  type Project,
  type Release,
  timeOf,
} from './api.ts';

const DAY = 86_400_000;
const SHOWN = 30 * DAY;
const MOST_WATCHED = 15;
const MOST_CHECKS = 20;
const PAGE = 100;

const readProjects = async (lab: Any) => {
  const list = await lab.get<Project[]>('/api/v4/projects', {
    query: { membership: true, archived: false, order_by: 'last_activity_at', sort: 'desc', per_page: PAGE },
  });
  return list;
};
let known: { at: number; list: Promise<Project[]> } | undefined;
const projectsNow = (lab: Any) => {
  if (!known || Date.now() - known.at > 20_000) {
    const list = readProjects(lab);
    known = { at: Date.now(), list };
    list.catch(() => (known = undefined));
  }
  return known.list;
};
export const forget = () => {
  known = undefined;
};
const recent = async (lab: Any) =>
  (await projectsNow(lab))
    .filter((found) => !found.empty_repo && (timeOf(found.last_activity_at) ?? 0) > Date.now() - SHOWN)
    .slice(0, MOST_WATCHED);
const allowed = <T>(work: Promise<T[]>): Promise<T[]> =>
  work.catch((error: unknown) => {
    if (has(error, 403, 404)) return [];
    throw error;
  });

let pullsSeen: Map<string, number> | undefined;
export const collectRepos = async (lab: Any): Promise<Draft<typeof repo>[]> =>
  (await projectsNow(lab)).map((found) => ({
    id: found.path_with_namespace,
    name: found.path_with_namespace,
    link: found.web_url,
    branch: found.default_branch ?? undefined,
    pushedAt: timeOf(found.last_activity_at),
    pulls: pullsSeen && (pullsSeen.get(found.path_with_namespace) ?? 0),
    issues: found.open_issues_count,
    private: found.visibility !== 'public',
  }));

export const collectPulls = async (lab: Any): Promise<Draft<typeof pullRequest>[]> => {
  const projects = new Map((await projectsNow(lab)).map((found) => [found.id, found.path_with_namespace]));
  const all = await lab.get<MergeRequest[]>('/api/v4/merge_requests', {
    query: { state: 'opened', scope: 'all', order_by: 'updated_at', per_page: PAGE },
  });
  const list = all.filter(({ project_id }) => projects.has(project_id));
  const counts = new Map<string, number>();
  const pulls = await Promise.all(
    list.map(async (found, index) => {
      const project = projects.get(found.project_id)!;
      counts.set(project, (counts.get(project) ?? 0) + 1);
      const full =
        index < MOST_CHECKS ? await lab.get<MergeRequest>(at(project, `/merge_requests/${found.iid}`)) : undefined;
      return {
        id: `${project}!${found.iid}`,
        name: found.title,
        link: found.web_url,
        state: 'pending' as const,
        repo: project,
        author: found.author?.username,
        openedAt: timeOf(found.created_at),
        checks: checksOf(full?.head_pipeline?.status),
        branch: found.source_branch,
        into: found.target_branch,
      };
    }),
  );
  pullsSeen = counts;
  return pulls;
};

const commitsSeen = new Map<number, { active: string; list: Draft<typeof change>[] }>();
export const collectChanges = async (lab: Any): Promise<Draft<typeof change>[]> => {
  const since = Date.now() - SHOWN;
  const lists = await Promise.all(
    (await recent(lab)).map(async (found) => {
      const before = commitsSeen.get(found.id);
      if (before?.active === found.last_activity_at) return before.list;
      const commits = await allowed(
        lab.get<Commit[]>(at(found.id, '/repository/commits'), { query: { per_page: 30 } }),
      );
      const list = commits.map((commit) => changeOf(found, commit));
      commitsSeen.set(found.id, { active: found.last_activity_at, list });
      return list;
    }),
  );
  return lists.flat().filter(({ at: time }) => time > since);
};
const changeOf = ({ path_with_namespace, default_branch }: Project, commit: Commit): Draft<typeof change> => ({
  id: `${path_with_namespace}@${commit.id}`,
  name: commit.title,
  link: commit.web_url,
  at: timeOf(commit.committed_date) ?? 0,
  author: commit.author_name,
  automatic: isRobot(commit.author_name),
  repo: path_with_namespace,
  branch: default_branch ?? undefined,
  commit: commit.id,
});

const states: Record<string, Draft<typeof build>['state']> = {
  success: 'succeeded',
  failed: 'failed',
  canceled: 'failed',
  canceling: 'running',
  running: 'running',
  created: 'scheduled',
  waiting_for_resource: 'scheduled',
  preparing: 'scheduled',
  pending: 'scheduled',
  scheduled: 'scheduled',
  manual: 'scheduled',
};
export const collectBuilds = async (lab: Any): Promise<Draft<typeof build>[]> => {
  const lists = await Promise.all(
    (await recent(lab))
      .filter(({ jobs_enabled }) => jobs_enabled !== false)
      .map(async ({ path_with_namespace: project }) => {
        const pipelines = await allowed(lab.get<Pipeline[]>(at(project, '/pipelines'), { query: { per_page: 10 } }));
        return pipelines.flatMap((found): Draft<typeof build>[] => {
          const state = states[found.status];
          if (!state) return [];
          const [started, ended] = [timeOf(found.created_at), timeOf(found.updated_at)];
          const done = state === 'succeeded' || state === 'failed';
          return [
            {
              id: `${project}/${found.id}`,
              name: found.name || `Pipeline of ${project.split('/').at(-1)}`,
              link: found.web_url,
              state,
              repo: project,
              branch: found.ref,
              commit: found.sha,
              startedAt: started,
              took: done && started && ended && ended >= started ? ended - started : undefined,
              problem: found.status === 'canceled' ? 'Canceled' : undefined,
            },
          ];
        });
      }),
  );
  return lists.flat();
};

export const collectReleases = async (lab: Any): Promise<Draft<typeof event>[]> => {
  const since = Date.now() - SHOWN;
  const lists = await Promise.all(
    (await recent(lab)).map(async ({ path_with_namespace: project, web_url }) => {
      const releases = await allowed(lab.get<Release[]>(at(project, '/releases'), { query: { per_page: 5 } }));
      return releases
        .filter(({ upcoming_release }) => !upcoming_release)
        .map((release) => ({
          id: `${project}/release/${release.tag_name}`,
          name: `${project.split('/').at(-1)} ${release.tag_name}`,
          link: release._links?.self ?? `${web_url}/-/releases`,
          at: timeOf(release.released_at) ?? 0,
          type: 'other' as const,
          reason: 'Release published',
          level: 'info' as const,
        }));
    }),
  );
  return lists.flat().filter(({ at: time }) => time > since);
};
