import { HttpError, type RequestOptions } from '@labstead/sdk';
import type { Any } from '../../_git/through.ts';

export interface Project {
  id: string;
  name: string;
}
export interface Repository {
  id: string;
  name: string;
  defaultBranch?: string;
  remoteUrl: string;
  webUrl: string;
  isDisabled?: boolean;
  project: Project;
}
export interface Pull {
  pullRequestId: number;
  title: string;
  status: 'notSet' | 'active' | 'abandoned' | 'completed';
  isDraft?: boolean;
  creationDate: string;
  createdBy?: { displayName?: string };
  sourceRefName: string;
  targetRefName: string;
  mergeStatus?: 'notSet' | 'queued' | 'conflicts' | 'succeeded' | 'rejectedByPolicy' | 'failure';
  lastMergeSourceCommit?: { commitId: string };
  lastMergeCommit?: { commitId: string };
  repository: Repository;
  forkSource?: object | null;
}
export interface Evaluation {
  status: 'queued' | 'running' | 'approved' | 'rejected' | 'notApplicable' | 'broken';
  configuration: {
    isBlocking: boolean;
    isEnabled: boolean;
    type: { displayName: string };
    settings?: { displayName?: string | null };
  };
}
export interface Commit {
  commitId: string;
  comment: string;
  author: { name: string; date: string };
  committer: { date: string };
  remoteUrl?: string;
}
export interface Build {
  id: number;
  buildNumber: string;
  status: 'inProgress' | 'completed' | 'cancelling' | 'postponed' | 'notStarted' | 'none';
  result?: 'none' | 'succeeded' | 'partiallySucceeded' | 'failed' | 'canceled';
  queueTime?: string;
  startTime?: string;
  finishTime?: string;
  sourceBranch: string;
  sourceVersion: string;
  definition: { name: string };
  repository?: { id: string };
  _links?: { web?: { href: string } };
}
export interface List<T> {
  value: T[];
}

const VERSION = '6.0';
const signedOut = () => new HttpError(401, 'The token is wrong or has ended');
export const ask = async <T>(lab: Any, path: string, { query, ...options }: RequestOptions = {}): Promise<T> => {
  const preview = /\/policy\/evaluations|\/connectionData/.test(path) ? '-preview' : '';
  const found = await lab
    .get<T | string>(path, {
      ...options,
      query: { ...query, 'api-version': VERSION + preview },
      headers: { Accept: 'application/json', 'X-TFS-FedAuthRedirect': 'Suppress' },
      redirect: 'manual',
    })
    .catch((error: unknown) => {
      throw isStatus(error, 302) ? signedOut() : error;
    });
  if (typeof found === 'string') throw signedOut();
  return found;
};
export const inProject = (project: string, path: string) => `/${encodeURIComponent(project)}/_apis${path}`;
export const projectOf = (repo: string) => repo.split('/')[0]!;
export const at = (repo: string, path = '') => {
  const [project, name] = repo.split('/') as [string, string];
  return inProject(project, `/git/repositories/${encodeURIComponent(name)}${path}`);
};
export const idOf = ({ project, name }: Repository) => `${project.name}/${name}`;
export const branchOf = (ref: string | undefined) => ref?.replace(/^refs\/heads\//, '');
export const isStatus = (error: unknown, ...statuses: number[]) =>
  error instanceof HttpError && statuses.includes(error.status);
export const explain = (error: unknown) => {
  if (!(error instanceof HttpError)) return error;
  try {
    const { message } = JSON.parse(error.text) as { message?: string };
    return message ? new Error(message.replace(/^(?:TF|VS)\d+: ?/, '')) : error;
  } catch {
    return error;
  }
};

export const policiesOf = async (lab: Any, { repository, pullRequestId }: Pull): Promise<Evaluation[]> => {
  const artifactId = `vstfs:///CodeReview/CodeReviewId/${repository.project.id}/${pullRequestId}`;
  const found = await ask<List<Evaluation>>(lab, inProject(repository.project.name, '/policy/evaluations'), {
    query: { artifactId },
  }).catch((error: unknown) => {
    if (isStatus(error, 403, 404)) return { value: [] };
    throw error;
  });
  return found.value.filter(({ status, configuration }) => configuration.isEnabled && status !== 'notApplicable');
};
export const checksOf = (policies: Evaluation[]) => {
  const builds = policies.filter(({ configuration }) => /^(?:Build|Status)$/.test(configuration.type.displayName));
  if (!builds.length) return undefined;
  if (builds.some(({ status }) => status === 'rejected' || status === 'broken')) return 'failed' as const;
  return builds.some(({ status }) => status !== 'approved') ? ('running' as const) : ('passed' as const);
};
