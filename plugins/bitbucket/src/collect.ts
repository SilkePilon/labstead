import {
  app,
  type build,
  type change,
  type Draft,
  firstLine,
  isRobot,
  type pullRequest,
  type repo,
  repoAddress,
} from '@labstead/sdk';
import { type Any, kept, timeOf } from '../../_git/through.ts';
import {
  ask,
  at,
  type Commit,
  checksOf,
  isStatus,
  or,
  type Page,
  type Pipeline,
  type Pull,
  type Repository,
  type Status,
} from './api.ts';

const SHOWN = 30 * 86_400_000;
const MOST_WATCHED = 12;
const MOST_CHECKS = 15;

const workspacesOf = async (lab: Any): Promise<string[]> => {
  const typed = String(lab.settings.workspaces ?? '')
    .split(/[\s,]+/)
    .filter(Boolean);
  const apps = await lab.items(app);
  const used = apps.flatMap(({ repo: address }) => {
    const found = address ? repoAddress(address) : undefined;
    return found && /(^|\.)bitbucket\.org$/.test(found.host) ? [found.path.split('/')[0]!] : [];
  });
  const own = [...typed, ...used];
  const known = await ask<Page<{ workspace: { slug: string } }>>(lab, '/user/workspaces', {
    query: { pagelen: 50 },
  }).catch((error: unknown) => {
    if (isStatus(error, 400, 403, 404) || (own.length && isStatus(error, 401))) return { values: [] };
    throw error;
  });
  return [...new Set([...own, ...known.values.map(({ workspace }) => workspace.slug)])];
};
const readRepos = async (lab: Any) => {
  const workspaces = await workspacesOf(lab);
  if (!workspaces.length)
    throw new Error('The token does not say which workspaces it may open. Name them in the settings of this plugin');
  const lists = await Promise.all(
    workspaces.map(async (name) => {
      const query = { role: 'member', sort: '-updated_on', pagelen: 50 };
      return or(
        ask<Page<Repository>>(lab, `/repositories/${encodeURIComponent(name)}`, { query }),
        undefined,
        403,
        404,
      );
    }),
  );
  if (!lists.some(Boolean)) throw new Error(`The token cannot open ${workspaces.join(', ')}`);
  return lists
    .flatMap((list) => list?.values ?? [])
    .sort((a, b) => (timeOf(b.updated_on) ?? 0) - (timeOf(a.updated_on) ?? 0));
};
export const reposNow = kept(60_000, readRepos);

const recent = async (lab: Any) => {
  const since = Date.now() - SHOWN;
  return (await reposNow(lab))
    .filter((one) => one.mainbranch && (timeOf(one.updated_on) ?? 0) > since)
    .slice(0, MOST_WATCHED);
};

let open: Map<string, number> | undefined;
export const collectRepos = async (lab: Any): Promise<Draft<typeof repo>[]> =>
  (await reposNow(lab)).map((found) => ({
    ...{ id: found.full_name, name: found.full_name, link: found.links.html.href, private: found.is_private },
    branch: found.mainbranch?.name,
    pushedAt: timeOf(found.updated_on),
    pulls: open?.get(found.full_name),
  }));

export const collectPulls = async (lab: Any): Promise<Draft<typeof pullRequest>[]> => {
  const counts = new Map<string, number>();
  const lists = await Promise.all(
    (await reposNow(lab)).slice(0, MOST_WATCHED).map(async ({ full_name }) => {
      const { values } = await ask<Page<Pull>>(lab, at(full_name, '/pullrequests'), {
        query: { state: 'OPEN', pagelen: 20 },
      });
      counts.set(full_name, values.length);
      return values.map((pull) => ({ repo: full_name, pull }));
    }),
  );
  open = counts;
  return Promise.all(
    lists.flat().map(async ({ repo: name, pull }, index) => {
      const statuses =
        index < MOST_CHECKS
          ? await ask<Page<Status>>(lab, at(name, `/pullrequests/${pull.id}/statuses`), { query: { pagelen: 50 } })
          : undefined;
      return {
        ...{ id: `${name}#${pull.id}`, name: pull.title, link: pull.links.html.href, state: 'pending' as const },
        ...{ repo: name, author: pull.author?.display_name, openedAt: timeOf(pull.created_on) },
        checks: statuses && checksOf(statuses.values),
        ...{ branch: pull.source.branch.name, into: pull.destination.branch.name },
      };
    }),
  );
};

const seen = new Map<string, { updated: string; list: Draft<typeof change>[] }>();
export const collectChanges = async (lab: Any): Promise<Draft<typeof change>[]> => {
  const lists = await Promise.all(
    (await recent(lab)).map(async ({ full_name, mainbranch, updated_on, links }) => {
      const before = seen.get(full_name);
      if (before?.updated === updated_on) return before.list;
      const branch = mainbranch!.name;
      const { values } = await ask<Page<Commit>>(lab, at(full_name, `/commits/${encodeURIComponent(branch)}`), {
        query: { pagelen: 30 },
      });
      const list = values.map((one): Draft<typeof change> => {
        const author = one.author.user?.display_name ?? one.author.raw.replace(/\s*<[^>]*>$/, '');
        return {
          ...{
            id: `${full_name}@${one.hash}`,
            name: firstLine(one.message),
            link: `${links.html.href}/commits/${one.hash}`,
          },
          ...{
            at: timeOf(one.date) ?? 0,
            author,
            automatic: isRobot(author),
            repo: full_name,
            branch,
            commit: one.hash,
          },
        };
      });
      seen.set(full_name, { updated: updated_on, list });
      return list;
    }),
  );
  return lists.flat().filter(({ at: time }) => time > Date.now() - SHOWN);
};

const results: Record<string, [Draft<typeof build>['state'], string?]> = {
  SUCCESSFUL: ['succeeded'],
  FAILED: ['failed'],
  ERROR: ['failed', 'The pipeline has an error'],
  STOPPED: ['failed', 'Canceled'],
  EXPIRED: ['failed', 'Expired'],
};
const stateOf = ({ name, result, stage }: Pipeline['state']): [Draft<typeof build>['state'], string?] => {
  if (name === 'COMPLETED') return results[result?.name ?? ''] ?? ['failed'];
  return name === 'PENDING' || stage?.name === 'PAUSED' ? ['scheduled'] : ['running'];
};
export const collectBuilds = async (lab: Any): Promise<Draft<typeof build>[]> => {
  const lists = await Promise.all(
    (await recent(lab)).map(async ({ full_name, links }) => {
      const { values } = await ask<Page<Pipeline>>(lab, at(full_name, '/pipelines'), {
        query: { sort: '-created_on', pagelen: 10 },
      }).catch((error: unknown) => {
        if (isStatus(error, 403, 404)) return { values: [] };
        throw error;
      });
      return values.map((run): Draft<typeof build> => {
        const [state, problem] = stateOf(run.state);
        const [started, ended] = [timeOf(run.created_on), timeOf(run.completed_on)];
        return {
          ...{ id: `${full_name}/${run.uuid}`, name: `Pipeline ${run.build_number}`, state, problem },
          link: `${links.html.href}/pipelines/results/${run.build_number}`,
          ...{ repo: full_name, branch: run.target.ref_name, commit: run.target.commit?.hash, startedAt: started },
          took: started && ended && ended >= started ? ended - started : undefined,
        };
      });
    }),
  );
  return lists.flat();
};
export const pipelineAt = (repository: string, uuid: string, path = '') =>
  at(repository, `/pipelines/${encodeURIComponent(uuid)}${path}`);
