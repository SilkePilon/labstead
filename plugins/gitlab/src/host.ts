import {
  type GitHost,
  type GitPull,
  type GitPulls,
  type GitWrite,
  type GitWritten,
  HttpError,
  isInnerHost,
  isRobot,
  mayBeSameHost,
  repoAddress,
} from '@labstead/sdk';
import {
  type Any,
  at,
  type Branch,
  type Commit,
  checksOf,
  explain,
  type FileInfo,
  has,
  type MergeRequest,
  type Project,
  reasonOf,
  timeOf,
} from './api.ts';

const PAGE = 100;
const PAGES_AT_ONCE = 6;
const RIGHTS_MS = 10 * 60_000;
const DEVELOPER = 30;
const OWN_BRANCH = 'labstead/';
const file = (path: string) => `/repository/files/${encodeURIComponent(path)}`;
const length = (text: string) => new TextEncoder().encode(text).length;
const blobOf = (lab: Any, text: string, size: number) =>
  lab.hash(size === 64 ? 'sha256' : 'sha1', `blob ${length(text)}\0${text}`);
let writing: Promise<unknown> = Promise.resolve();
const alone = <T>(write: () => Promise<T>): Promise<T> => {
  const mine = writing.then(write, write);
  writing = mine.catch(() => {});
  return mine;
};
const orNull = async <T>(work: Promise<T>) =>
  work.catch((error: unknown) => {
    if (has(error, 404)) return null;
    throw error;
  });

let scope: { at: number; writes: Promise<boolean> } | undefined;
const tokenWrites = (lab: Any) => {
  if (!scope || Date.now() - scope.at > RIGHTS_MS) {
    const writes = lab.get<{ scopes?: string[] }>('/api/v4/personal_access_tokens/self').then(
      ({ scopes }) => !scopes?.length || scopes.some((one) => !/^read_|^write_repository$/.test(one)),
      (error: unknown) => {
        if (has(error, 400, 403, 404)) return true;
        throw error;
      },
    );
    scope = { at: Date.now(), writes };
    writes.catch(() => (scope = undefined));
  }
  return scope.writes;
};
const mayPush = async (lab: Any, { id, archived, default_branch, permissions }: Project) => {
  if (archived || !(await tokenWrites(lab))) return false;
  const level = Math.max(permissions?.project_access?.access_level ?? 0, permissions?.group_access?.access_level ?? 0);
  if (level >= DEVELOPER || !default_branch) return level >= DEVELOPER;
  const branch = await orNull(lab.get<Branch>(at(id, `/repository/branches/${encodeURIComponent(default_branch)}`)));
  return branch?.can_push ?? false;
};

const find: GitHost<Any>['find'] = async (lab, { address }) => {
  const asked = repoAddress(address);
  const own = repoAddress(`${lab.config.address}/x`);
  const folder = own?.path.replace(/\/?x$/, '');
  if (!asked?.path.includes('/') || !own || !mayBeSameHost(asked.host, own.host)) return null;
  const path = folder && asked.path.startsWith(`${folder}/`) ? asked.path.slice(folder.length + 1) : asked.path;
  const found = await orNull(lab.get<Project>(at(path.replace(/\/-\/.*$/, ''))));
  if (!found) return null;
  const hosts = [own.host, `altssh.${own.host}`].concat(
    [found.http_url_to_repo, found.ssh_url_to_repo].map((link) => repoAddress(link)?.host ?? ''),
  );
  const sure = hosts.includes(asked.host);
  if (!sure && !isInnerHost(asked.host)) return null;
  return {
    ...{ repo: found.path_with_namespace, branch: found.default_branch ?? 'main', link: found.web_url, sure },
    writes: await mayPush(lab, found),
  };
};

interface Entry {
  id: string;
  path: string;
  type: string;
}
const tree: GitHost<Any>['tree'] = async (lab, { repo, ref, path = '' }) => {
  const folder = path.replace(/^\.?\/+|\/+$/g, '').replace(/^\.$/, '');
  const load = async (page: number) => {
    const answer = await lab.fetch(at(repo, '/repository/tree'), {
      query: { ref, path: folder || undefined, recursive: true, per_page: PAGE, page },
    });
    if (answer.status === 404) return { entries: [], pages: 1 };
    if (!answer.ok) throw new HttpError(answer.status, undefined, await answer.text());
    return { entries: await answer.json<Entry[]>(), pages: Number(answer.headers['x-total-pages']) || undefined };
  };
  const first = await load(1);
  const entries = [...first.entries];
  let full = entries.length === PAGE;
  for (let page = 2; full && page <= (first.pages ?? Number.POSITIVE_INFINITY); page += PAGES_AT_ONCE) {
    const most = Math.min(PAGES_AT_ONCE, (first.pages ?? Number.POSITIVE_INFINITY) - page + 1);
    const lists = await Promise.all(Array.from({ length: most }, (_, index) => load(page + index)));
    entries.push(...lists.flatMap((list) => list.entries));
    full = lists.at(-1)!.entries.length === PAGE;
  }
  const files = entries
    .filter(({ type }) => type === 'blob')
    .map((entry) => ({ path: entry.path, size: 0, id: entry.id }));
  if (files.length || !folder) return files;
  const one = await orNull(
    lab.get<FileInfo & { size: number }>(at(repo, file(folder)), { query: { ref: ref ?? 'HEAD' } }),
  );
  return one ? [{ path: folder, size: one.size, id: one.blob_id }] : [];
};

const read: GitHost<Any>['read'] = async (lab, { repo, path, ref = 'HEAD' }) => {
  const answer = await lab.fetch(at(repo, `${file(path)}/raw`), { query: { ref } });
  if (!answer.ok) throw new HttpError(answer.status, answer.status === 404 ? `${path} is not in ${repo}` : undefined);
  return answer.text();
};

const commits: GitHost<Any>['commits'] = async (lab, { repo, ref, path, since = 0, limit = 50 }) => {
  const list = await orNull(
    lab.get<Commit[]>(at(repo, '/repository/commits'), {
      query: {
        ref_name: ref,
        path: path || undefined,
        since: since ? new Date(since).toISOString() : undefined,
        per_page: Math.min(limit, PAGE),
      },
    }),
  );
  return (list ?? []).map((found) => ({
    id: found.id,
    time: timeOf(found.committed_date) ?? 0,
    title: found.title,
    author: found.author_name,
    automatic: isRobot(found.author_name),
    parent: found.parent_ids[0],
    link: found.web_url,
  }));
};

interface FileDiff {
  diff: string;
  old_path: string;
  new_path: string;
  new_file: boolean;
  deleted_file: boolean;
}
const diff: GitHost<Any>['diff'] = async (lab, { repo, commit }) => {
  const parts: string[] = [];
  for (let page = 1; ; page++) {
    const files = await lab.get<FileDiff[]>(at(repo, `/repository/commits/${encodeURIComponent(commit)}/diff`), {
      query: { per_page: PAGE, page },
    });
    for (const one of files) {
      const from = one.new_file ? '/dev/null' : `a/${one.old_path}`;
      const to = one.deleted_file ? '/dev/null' : `b/${one.new_path}`;
      parts.push(`diff --git a/${one.old_path} b/${one.new_path}\n--- ${from}\n+++ ${to}\n${one.diff}`);
    }
    if (files.length < PAGE) return parts.join('\n');
  }
};

const actionOf = async (lab: Any, repo: string, ref: string, { path, before, text }: GitWrite) => {
  const now = await orNull(lab.get<FileInfo>(at(repo, file(path)), { query: { ref } }));
  const known = typeof before === 'string' ? await blobOf(lab, before, now?.blob_id.length ?? 40) : before;
  if (known !== undefined && (now?.blob_id ?? null) !== known) return null;
  return {
    action: text === null ? 'delete' : now ? 'update' : 'create',
    file_path: path,
    ...(text === null ? {} : { content: text }),
    ...(now ? { last_commit_id: now.last_commit_id } : {}),
  };
};
const refused = (error: unknown): GitWritten => {
  const reason = reasonOf(error) ?? '';
  if (/not allowed to (push|commit)|protected/i.test(reason)) return { refused: 'protected' };
  if (
    /has changed since|already exists|doesn't exist|does not exist|could not update/i.test(reason) &&
    !/branch/i.test(reason)
  )
    return { refused: 'changed' };
  throw explain(error);
};
const commit: GitHost<Any>['commit'] = async (lab, { repo, branch, from = branch, message, files }) => {
  const target = await orNull(lab.get<Branch>(at(repo, `/repository/branches/${encodeURIComponent(from)}`)));
  if (!target && !(from === branch && (await lab.get<Project>(at(repo))).empty_repo))
    throw new HttpError(404, `There is no branch ${from} in ${repo}`);
  if (target && from === branch && !target.can_push) return { refused: 'protected' };
  const actions = await Promise.all(files.map((one) => actionOf(lab, repo, target?.commit.id ?? branch, one)));
  if (actions.some((action) => action === null)) return { refused: 'changed' };
  try {
    const content = { branch, ...(from === branch ? {} : { start_branch: from }), commit_message: message, actions };
    const made = await alone(() => lab.post<Commit>(at(repo, '/repository/commits'), content, { timeout: '55s' }));
    return { id: made.id, link: made.web_url };
  } catch (error) {
    return refused(error);
  }
};

const propose: GitPulls<Any>['propose'] = async (lab, { repo, branch, into, title, text }) => {
  try {
    const made = await lab.post<MergeRequest>(at(repo, '/merge_requests'), {
      source_branch: branch,
      target_branch: into,
      title,
      description: text,
      remove_source_branch: true,
    });
    return { id: String(made.iid), link: made.web_url };
  } catch (error) {
    throw explain(error);
  }
};

const checking = new Set(['checking', 'unchecked', 'preparing', 'approvals_syncing']);
const whys: Record<string, string> = {
  ci_must_pass: 'The pipeline has to succeed first',
  ci_still_running: 'The pipeline is not finished',
  discussions_not_resolved: 'Open discussions have to be resolved',
  draft_status: 'This merge request is a draft',
  not_approved: 'An approval is required',
  requested_changes: 'A reviewer requested changes',
  merge_request_blocked: 'Another merge request has to go first',
  need_rebase: 'The branch is behind and has to be updated first',
  status_checks_must_pass: 'Status checks are not finished',
  security_policy_violations: 'A security policy is not met',
  security_policy_pipeline_check: 'The pipeline has to succeed first',
  locked_paths: 'A file is locked',
};
const statusOf = ({ detailed_merge_status: detailed, merge_status: plain, work_in_progress: draft }: MergeRequest) => {
  if (detailed) return detailed;
  if (draft) return 'draft_status';
  if (plain === 'can_be_merged') return 'mergeable';
  return plain === 'cannot_be_merged' ? 'conflict' : 'checking';
};
const mergesOf = (found: MergeRequest): Pick<GitPull, 'merges' | 'why'> => {
  const status = statusOf(found);
  if (status === 'conflict' || found.has_conflicts)
    return { merges: 'conflict', why: 'The files changed in the meantime' };
  if (status === 'mergeable') return { merges: 'yes' };
  if (checking.has(status)) return { merges: 'unknown' };
  return { merges: 'blocked', why: whys[status] ?? 'GitLab does not allow the merge yet' };
};
const readPull = async (lab: Any, repo: string, id: string) => {
  const path = at(repo, `/merge_requests/${Number(id)}`);
  let found = await lab.get<MergeRequest>(path);
  for (let attempt = 1; found.state === 'opened' && checking.has(statusOf(found)) && attempt <= 8; attempt++) {
    await lab.sleep(attempt * 300);
    found = await lab.get<MergeRequest>(path);
  }
  return found;
};
const mergedAs = (found: MergeRequest) => found.merge_commit_sha ?? found.squash_commit_sha ?? found.sha;
const pull: GitPulls<Any>['pull'] = async (lab, { repo, id }) => {
  const found = await readPull(lab, repo, id);
  const open = found.state === 'opened' || found.state === 'locked';
  return {
    id,
    title: found.title,
    link: found.web_url,
    state: open ? 'open' : found.state === 'merged' ? 'merged' : 'closed',
    branch: found.source_branch,
    into: found.target_branch,
    commit: found.state === 'merged' ? mergedAs(found) : undefined,
    checks: open ? checksOf(found.head_pipeline?.status) : undefined,
    ...(open ? mergesOf(found) : { merges: 'unknown' as const }),
  };
};
const merge: GitPulls<Any>['merge'] = async (lab, { repo, id }) => {
  const found = await readPull(lab, repo, id);
  const { merges, why } = mergesOf(found);
  if (merges === 'conflict' || merges === 'blocked') throw new Error(why);
  try {
    const merged = await alone(() =>
      lab.put<MergeRequest>(
        at(repo, `/merge_requests/${found.iid}/merge`),
        {
          sha: found.sha,
          should_remove_source_branch: found.source_branch.startsWith(OWN_BRANCH) || undefined,
        },
        { timeout: '55s' },
      ),
    );
    return { commit: mergedAs(merged) };
  } catch (error) {
    throw explain(error);
  }
};
const close: GitPulls<Any>['close'] = async (lab, { repo, id }) => {
  try {
    const found = await lab.put<MergeRequest>(at(repo, `/merge_requests/${Number(id)}`), { state_event: 'close' });
    if (found.source_branch.startsWith(OWN_BRANCH) && found.source_project_id === found.project_id)
      await orNull(lab.delete(at(repo, `/repository/branches/${encodeURIComponent(found.source_branch)}`)));
  } catch (error) {
    throw explain(error);
  }
};

export const pulls: GitPulls<Any> = {
  name: 'merge request',
  propose,
  pull,
  merge,
  close,
};
export const host: GitHost<Any> = {
  on: ['repo'],
  find,
  tree,
  read,
  commits,
  diff,
  commit,
  pulls,
  folders: ['.gitlab'],
};
