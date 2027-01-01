import { HttpError, type Lab } from '@labstead/sdk';

export type Any = Lab<any, any, any>;
export interface Project {
  id: number;
  path_with_namespace: string;
  web_url: string;
  http_url_to_repo: string;
  ssh_url_to_repo: string;
  default_branch: string | null;
  visibility: string;
  archived: boolean;
  empty_repo: boolean;
  last_activity_at: string;
  open_issues_count?: number;
  jobs_enabled?: boolean;
  merge_requests_enabled?: boolean;
  permissions?: { project_access: { access_level: number } | null; group_access: { access_level: number } | null };
}
export interface Commit {
  id: string;
  title: string;
  author_name: string;
  committed_date: string;
  parent_ids: string[];
  web_url: string;
}
export interface MergeRequest {
  iid: number;
  project_id: number;
  title: string;
  state: 'opened' | 'closed' | 'locked' | 'merged';
  created_at: string;
  source_branch: string;
  target_branch: string;
  source_project_id: number;
  author: { username: string } | null;
  detailed_merge_status?: string;
  merge_status?: string;
  work_in_progress?: boolean;
  has_conflicts: boolean;
  merge_commit_sha: string | null;
  squash_commit_sha: string | null;
  sha: string;
  web_url: string;
  references?: { full: string };
  head_pipeline?: { status: string } | null;
}
export interface Pipeline {
  id: number;
  name: string | null;
  sha: string;
  ref: string;
  status: string;
  source: string;
  created_at: string;
  updated_at: string;
  web_url: string;
}
export interface FileInfo {
  blob_id: string;
  last_commit_id: string;
}
export interface Branch {
  can_push: boolean;
  commit: { id: string };
}
export interface Release {
  name: string;
  tag_name: string;
  released_at: string;
  upcoming_release: boolean;
  _links?: { self?: string };
}

export const at = (project: string | number, path = '') => `/api/v4/projects/${encodeURIComponent(project)}${path}`;
export const timeOf = (text: string | null | undefined) => {
  const time = text ? Date.parse(text) : Number.NaN;
  return time > 0 ? time : undefined;
};
export const has = (error: unknown, ...statuses: number[]) =>
  error instanceof HttpError && statuses.includes(error.status);

export const reasonOf = (error: unknown): string | undefined => {
  if (!(error instanceof HttpError)) return undefined;
  try {
    const { message, error: short } = JSON.parse(error.text) as { message?: unknown; error?: string };
    const text = Array.isArray(message)
      ? message.join(', ')
      : message && typeof message === 'object'
        ? Object.entries(message)
            .map(([name, list]) => `${name} ${Array.isArray(list) ? list.join(', ') : list}`)
            .join(', ')
        : message;
    return String(text || short || '').replace(/^\d{3} /, '') || undefined;
  } catch {
    return undefined;
  }
};
export const explain = (error: unknown) => {
  const reason = reasonOf(error);
  if (reason === 'insufficient_scope') return new Error('The token needs the scope api');
  return reason ? new Error(reason) : error;
};

export const checksOf = (status: string | undefined) => {
  if (!status || status === 'skipped' || status === 'manual') return undefined;
  if (status === 'success') return 'passed' as const;
  return status === 'failed' || status === 'canceled' ? ('failed' as const) : ('running' as const);
};
