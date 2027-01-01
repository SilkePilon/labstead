import { type GitPull, HttpError, type Lab } from '@labstead/sdk';

export type Any = Lab<any, any, any>;
export interface Repository {
  full_name: string;
  html_url: string;
  clone_url: string;
  ssh_url: string;
  default_branch: string;
  default_merge_style?: string;
  private: boolean;
  archived: boolean;
  empty: boolean;
  mirror: boolean;
  has_actions?: boolean;
  has_pull_requests?: boolean;
  updated_at: string;
  open_issues_count?: number;
  open_pr_counter?: number;
  release_counter?: number;
  permissions?: { push: boolean };
}
export interface Commit {
  sha: string;
  html_url: string;
  commit: { message: string; author: { name: string; date: string }; committer: { date: string } };
  parents?: { sha: string }[] | null;
}
export interface Pull {
  number: number;
  title: string;
  html_url: string;
  state: 'open' | 'closed';
  merged: boolean;
  mergeable: boolean;
  merge_commit_sha: string | null;
  created_at: string;
  user: { login: string } | null;
  head: { ref: string; sha: string };
  base: { ref: string };
}
export interface Branch {
  commit: { id: string };
  protected: boolean;
  user_can_push: boolean;
  enable_status_check: boolean;
  status_check_contexts: string[] | null;
  required_approvals: number;
}
export interface Run {
  id: number;
  title?: string;
  display_title?: string;
  workflow_id?: string;
  path?: string;
  status: string;
  conclusion?: string | null;
  prettyref?: string;
  head_branch?: string;
  commit_sha?: string;
  head_sha?: string;
  html_url: string;
  created?: string;
  started?: string;
  stopped?: string;
  started_at?: string;
  completed_at?: string;
}
export interface Release {
  id: number;
  name: string;
  tag_name: string;
  html_url: string;
  published_at: string;
  draft: boolean;
}

export const at = (repo: string, path = '') =>
  `/api/v1/repos/${repo.split('/').map(encodeURIComponent).join('/')}${path}`;
export const inPath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

export const timeOf = (text: string | null | undefined) => {
  const time = text ? Date.parse(text) : Number.NaN;
  return time > 0 ? time : undefined;
};

export const reasonOf = (error: unknown) => {
  if (!(error instanceof HttpError)) return undefined;
  try {
    const { message } = JSON.parse(error.text) as { message?: string };
    return message || undefined;
  } catch {
    return undefined;
  }
};

export async function checksOf(lab: Any, repo: string, commit: string): Promise<GitPull['checks']> {
  const { state, total_count } = await lab.get<{ state: string; total_count: number }>(
    at(repo, `/commits/${commit}/status`),
  );
  if (!total_count) return undefined;
  if (state === 'success' || state === 'warning') return 'passed';
  return state === 'pending' ? 'running' : 'failed';
}
