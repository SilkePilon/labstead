import { type Answer, HttpError, type Lab } from '@labstead/sdk';

export type Any = Lab<any, any, any>;
export interface Repository {
  full_name: string;
  html_url: string;
  default_branch: string;
  private: boolean;
  archived: boolean;
  disabled?: boolean;
  pushed_at: string | null;
  open_issues_count: number;
  permissions?: { push?: boolean };
  allow_merge_commit?: boolean;
  allow_squash_merge?: boolean;
  allow_rebase_merge?: boolean;
  delete_branch_on_merge?: boolean;
}
export interface Commit {
  sha: string;
  html_url: string;
  commit: { message: string; author: { name: string; date: string } | null; committer: { date: string } | null };
  author: { login: string; type: string } | null;
  parents: { sha: string }[];
}
export interface Pull {
  number: number;
  title: string;
  html_url: string;
  state: 'open' | 'closed';
  merged_at: string | null;
  merge_commit_sha: string | null;
  mergeable?: boolean | null;
  mergeable_state?: string;
  draft?: boolean;
  created_at: string;
  user: { login: string } | null;
  head: { ref: string; sha: string; repo: { full_name: string } | null };
  base: { ref: string };
}
export interface Run {
  id: number;
  name: string | null;
  display_title: string;
  head_branch: string | null;
  head_sha: string;
  status: string | null;
  conclusion: string | null;
  html_url: string;
  created_at: string;
  run_started_at?: string;
  updated_at: string;
}
export interface Release {
  id: number;
  name: string | null;
  tag_name: string;
  html_url: string;
  published_at: string | null;
  draft: boolean;
}

const VERSION = { 'X-GitHub-Api-Version': '2022-11-28' };
const LATER_MS = 60_000;
const MOST_KEPT = 200;

interface Kept {
  etag: string;
  value: unknown;
}
const kept = new Map<string, Kept>();
let quietUntil = 0;

export const inPath = (path: string) => path.split('/').map(encodeURIComponent).join('/');
export const at = (repo: string, path = '') => `/repos/${inPath(repo)}${path}`;
export const timeOf = (text: string | null | undefined) => {
  const time = text ? Date.parse(text) : Number.NaN;
  return time > 0 ? time : undefined;
};

const limited = ({ status, headers }: Pick<Answer, 'status' | 'headers'>) =>
  status === 429 ||
  (status === 403 && (headers['x-ratelimit-remaining'] === '0' || headers['retry-after'] !== undefined));
const clock = (time: number) => new Date(time).toISOString().slice(11, 16);
const holdBack = (headers: Record<string, string>) => {
  const wait = Number(headers['retry-after']);
  const reset = Number(headers['x-ratelimit-reset']) * 1000;
  quietUntil = wait ? Date.now() + wait * 1000 : reset > Date.now() ? reset : Date.now() + LATER_MS;
};
const limitError = () => new HttpError(429, `GitHub accepts no more requests until ${clock(quietUntil)} UTC`);

const check = async (answer: Answer): Promise<Answer> => {
  if (answer.ok || answer.status === 304) return answer;
  if (limited(answer)) {
    holdBack(answer.headers);
    throw limitError();
  }
  throw new HttpError(answer.status, undefined, await answer.text());
};

export const send = async <T>(lab: Any, method: string, path: string, json?: unknown): Promise<T> => {
  if (quietUntil > Date.now()) throw limitError();
  const answer = await check(
    await lab.fetch(path, { method, headers: VERSION, ...(json === undefined ? {} : { json }) }),
  );
  return (answer.status === 204 ? undefined : await answer.json()) as T;
};

export const load = async <T, R = T>(
  lab: Any,
  path: string,
  {
    query,
    pick = (value) => value as unknown as R,
    headers,
  }: {
    query?: Record<string, string | number | undefined>;
    pick?: (value: T) => R;
    headers?: Record<string, string>;
  } = {},
): Promise<R> => {
  const key = `${path}?${new URLSearchParams(Object.entries(query ?? {}).flatMap(([name, value]) => (value === undefined ? [] : [[name, String(value)] as [string, string]])))}`;
  const known = kept.get(key);
  if (quietUntil > Date.now()) {
    if (known) return known.value as R;
    throw limitError();
  }
  const answer = await check(
    await lab.fetch(path, {
      query,
      headers: { ...VERSION, ...headers, ...(known ? { 'If-None-Match': known.etag } : {}) },
    }),
  );
  if (answer.status === 304 && known) return known.value as R;
  const value = pick((await answer.json()) as T);
  const { etag } = answer.headers;
  kept.delete(key);
  if (etag) kept.set(key, { etag, value });
  if (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value!);
  return value;
};

export const loadText = async (lab: Any, path: string, accept: string): Promise<string> => {
  if (quietUntil > Date.now()) throw limitError();
  return (await check(await lab.fetch(path, { headers: { ...VERSION, Accept: accept } }))).text();
};

export const reasonOf = (error: unknown): string | undefined => {
  if (!(error instanceof HttpError)) return undefined;
  try {
    const { message, errors } = JSON.parse(error.text) as {
      message?: string;
      errors?: ({ message?: string } | string)[];
    };
    const first = errors?.[0];
    return (typeof first === 'string' ? first : first?.message) || message || undefined;
  } catch {
    return undefined;
  }
};
export const explain = (error: unknown) => {
  const reason = reasonOf(error);
  if (reason && /resource not accessible by (personal access token|integration)/i.test(reason))
    return new Error('The token does not allow this. Add the permission on GitHub');
  return reason ? new Error(reason) : error;
};

type State = 'running' | 'passed' | 'failed';
const good = new Set(['success', 'neutral', 'skipped']);
const worst = (states: State[]): State | undefined =>
  (['failed', 'running', 'passed'] as const).find((state) => states.includes(state));
const runState = ({ status, conclusion }: { status: string | null; conclusion: string | null }): State =>
  status !== 'completed' ? 'running' : good.has(conclusion ?? '') ? 'passed' : 'failed';

let noChecks = false;
const checkRuns = async (lab: Any, repo: string, commit: string): Promise<State[]> => {
  type Runs = { check_runs: { status: string; conclusion: string | null }[] };
  if (!noChecks) {
    try {
      return await load(lab, at(repo, `/commits/${commit}/check-runs`), {
        query: { per_page: 100 },
        pick: ({ check_runs }: Runs) => check_runs.map(runState),
      });
    } catch (error) {
      if (!(error instanceof HttpError) || error.status !== 403) throw error;
      noChecks = true;
    }
  }
  return load(lab, at(repo, '/actions/runs'), {
    query: { head_sha: commit, per_page: 50 },
    pick: ({ workflow_runs }: { workflow_runs: Run[] }) => workflow_runs.map(runState),
  }).catch((error: unknown) => {
    if (error instanceof HttpError && (error.status === 403 || error.status === 404)) return [];
    throw error;
  });
};
const statuses = (lab: Any, repo: string, commit: string) =>
  load(lab, at(repo, `/commits/${commit}/status`), {
    pick: ({ statuses: list }: { statuses: { state: string }[] }) =>
      list.map(({ state }): State => (state === 'success' ? 'passed' : state === 'pending' ? 'running' : 'failed')),
  }).catch((error: unknown): State[] => {
    if (error instanceof HttpError && (error.status === 403 || error.status === 404)) return [];
    throw error;
  });
export const checksOf = async (lab: Any, repo: string, commit: string) =>
  worst((await Promise.all([checkRuns(lab, repo, commit), statuses(lab, repo, commit)])).flat());
