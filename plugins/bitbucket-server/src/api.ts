import { HttpError } from '@labstead/sdk';
import type { Any } from '../../_git/through.ts';

export interface Link {
  href: string;
  name?: string;
}
export interface Repository {
  slug: string;
  name: string;
  public?: boolean;
  archived?: boolean;
  defaultBranch?: string;
  project: { key: string };
  links: { self?: Link[]; clone?: Link[] };
}
interface Ref {
  id: string;
  displayId: string;
  latestCommit: string;
  repository?: Repository;
}
export interface Pull {
  id: number;
  version: number;
  title: string;
  state: 'OPEN' | 'MERGED' | 'DECLINED';
  createdDate: number;
  author?: { user: { displayName: string } };
  fromRef: Ref;
  toRef: Ref;
  properties?: { mergeCommit?: { id: string } };
  links: { self: Link[] };
}
export interface Mergeable {
  conflicted: boolean;
  outcome?: 'CLEAN' | 'CONFLICTED' | 'UNKNOWN';
  vetoes?: { summaryMessage: string }[];
}
export interface Commit {
  id: string;
  message: string;
  committerTimestamp: number;
  author: { name: string; displayName?: string };
}
export interface Stats {
  successful: number;
  failed: number;
  inProgress: number;
  cancelled?: number;
}
export interface Page<T> {
  values: T[];
  isLastPage: boolean;
  nextPageStart?: number | null;
}

export const api = '/rest/api/latest';
const parts = (repo: string) => repo.split('/').map(encodeURIComponent);
const inProject = (repo: string) => {
  const [project, slug] = parts(repo);
  return `/projects/${project}/repos/${slug}`;
};
export const at = (repo: string, path = '') => `${api}${inProject(repo)}${path}`;
export const branchesAt = (repo: string) => `/rest/branch-utils/latest${inProject(repo)}/branches`;
export const webAt = (lab: Any, repo: string, path = '') =>
  `${String(lab.config.address).replace(/\/+$/, '')}${inProject(repo)}${path}`;
export const idOf = ({ project, slug }: Repository) => `${project.key}/${slug}`;
export const isStatus = (error: unknown, ...statuses: number[]) =>
  error instanceof HttpError && statuses.includes(error.status);

export const reasonOf = (error: unknown): string | undefined => {
  if (!(error instanceof HttpError)) return undefined;
  try {
    const { errors } = JSON.parse(error.text) as {
      errors?: { message?: string; vetoes?: { summaryMessage: string }[] }[];
    };
    return errors?.flatMap(({ vetoes }) => vetoes ?? [])[0]?.summaryMessage ?? errors?.[0]?.message;
  } catch {
    return undefined;
  }
};
export const explain = (error: unknown) => {
  const reason = reasonOf(error);
  return reason ? new Error(reason) : error;
};

export const checksOf = async (lab: Any, commit: string) => {
  const stats = await lab.get<Stats>(`/rest/build-status/latest/commits/stats/${commit}`);
  if (stats.failed || stats.cancelled) return 'failed' as const;
  if (stats.inProgress) return 'running' as const;
  return stats.successful ? ('passed' as const) : undefined;
};
