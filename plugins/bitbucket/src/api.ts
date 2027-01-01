import { HttpError, type RequestOptions } from '@labstead/sdk';
import type { Any } from '../../_git/through.ts';

export interface Link {
  href: string;
  name?: string;
}
export interface Repository {
  full_name: string;
  is_private: boolean;
  updated_on: string;
  mainbranch?: { name: string } | null;
  links: { html: Link; clone: Link[] };
}
interface End {
  branch: { name: string; default_merge_strategy?: string };
  commit: { hash: string } | null;
  repository?: { full_name: string } | null;
}
export interface Pull {
  id: number;
  title: string;
  state: 'OPEN' | 'MERGED' | 'DECLINED' | 'SUPERSEDED';
  draft?: boolean;
  created_on: string;
  author?: { display_name?: string } | null;
  source: End;
  destination: End;
  merge_commit?: { hash: string } | null;
  links: { html: Link };
}
export interface Status {
  state: 'FAILED' | 'INPROGRESS' | 'STOPPED' | 'SUCCESSFUL';
}
export interface Check {
  type: string;
  status: 'PASSED' | 'FAILED' | 'PENDING' | 'SKIPPED' | 'UNKNOWN';
  blocking: boolean;
  reason?: string;
  name?: string;
}
export interface Commit {
  hash: string;
  date: string;
  message: string;
  author: { raw: string; user?: { display_name?: string } };
}
export interface Pipeline {
  uuid: string;
  build_number: number;
  created_on: string;
  completed_on?: string;
  state: { name: string; result?: { name: string }; stage?: { name: string } };
  target: { type: string; ref_type?: string; ref_name?: string; commit?: { hash: string } };
}
export interface Page<T> {
  values: T[];
  next?: string;
}

const reasons: [RegExp, string][] = [
  [/required_scopes|privilege scopes|scope/i, 'The token needs more permissions, see the guide of the key'],
];
export const reasonOf = (error: unknown): string | undefined => {
  if (!(error instanceof HttpError)) return undefined;
  try {
    const { error: found } = JSON.parse(error.text) as { error?: { message?: string; detail?: unknown } };
    const detail = typeof found?.detail === 'string' ? found.detail : undefined;
    return reasons.find(([sign]) => sign.test(error.text) && error.status === 403)?.[1] ?? detail ?? found?.message;
  } catch {
    return undefined;
  }
};
export const explain = (error: unknown) => {
  const reason = reasonOf(error);
  return reason ? new Error(reason) : error;
};
export const isStatus = (error: unknown, ...statuses: number[]) =>
  error instanceof HttpError && statuses.includes(error.status);

const authorization = (lab: Any) =>
  lab.config.email ? `Basic ${btoa(`${lab.config.email}:${lab.secret('token')}`)}` : `Bearer ${lab.secret('token')}`;
export const ask = <T>(lab: Any, path: string, options: RequestOptions = {}): Promise<T> =>
  lab.get<T>(`/2.0${path}`, {
    ...options,
    headers: { Authorization: authorization(lab), Accept: 'application/json', ...options.headers },
  });
export const at = (repo: string, path = '') =>
  `/repositories/${repo.split('/').map(encodeURIComponent).join('/')}${path}`;
export const or = <T, F>(work: Promise<T>, fallback: F, ...statuses: number[]): Promise<T | F> =>
  work.catch((error: unknown) => {
    if (isStatus(error, ...statuses)) return fallback;
    throw error;
  });

export const checksOf = (list: Status[]) => {
  if (!list.length) return undefined;
  if (list.some(({ state }) => state === 'FAILED' || state === 'STOPPED')) return 'failed' as const;
  return list.some(({ state }) => state === 'INPROGRESS') ? ('running' as const) : ('passed' as const);
};
