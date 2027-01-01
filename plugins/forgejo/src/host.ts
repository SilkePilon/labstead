import {
  firstLine,
  type GitHost,
  type GitPull,
  type GitPulls,
  type GitWrite,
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
  inPath,
  type Pull,
  type Repository,
  reasonOf,
  timeOf,
} from './api.ts';

const TREE_PAGE = 1000;
const RIGHTS_MS = 10 * 60_000;

const length = (text: string) => new TextEncoder().encode(text).length;
const blobOf = (lab: Any, text: string) => lab.hash('sha1', `blob ${length(text)}\0${text}`);
const encoded = (text: string) => {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
};
const missing = (error: unknown) => error instanceof HttpError && error.status === 404;

let writing: { at: number; allowed: Promise<boolean> } | undefined;
const mayWrite = (lab: Any, repo: string) => {
  if (!writing || Date.now() - writing.at > RIGHTS_MS) {
    const allowed = lab.fetch(at(repo, '/branches'), { method: 'POST', json: {} }).then(({ status }) => status !== 403);
    writing = { at: Date.now(), allowed };
    allowed.catch(() => (writing = undefined));
  }
  return writing.allowed;
};

const find: GitHost<Any>['find'] = async (lab, { address }) => {
  const asked = repoAddress(address);
  const repo = asked?.path.split('/').slice(-2).join('/');
  if (!asked || !repo?.includes('/')) return null;
  const own = repoAddress(`${lab.config.address}/x`);
  const hosted = asked.host === own?.host;
  if (!hosted && own && !mayBeSameHost(asked.host, own.host)) return null;
  const found = await lab.get<Repository>(at(repo)).catch((error: unknown) => {
    if (missing(error)) return null;
    throw error;
  });
  if (!found) return null;
  const hosts = [found.clone_url, found.ssh_url, found.html_url].map((link) => repoAddress(link)?.host);
  const sure = hosted || hosts.includes(asked.host);
  if (!sure && !isInnerHost(asked.host)) return null;
  const open = Boolean(found.permissions?.push) && !found.archived && !found.mirror;
  return {
    repo: found.full_name,
    branch: found.default_branch,
    link: found.html_url,
    writes: open && (await mayWrite(lab, found.full_name)),
    sure,
  };
};

const tree: GitHost<Any>['tree'] = async (lab, { repo, ref = 'HEAD', path = '' }) => {
  const files: { path: string; size: number; id: string }[] = [];
  const folder = path.replace(/^\.?\/+|\/+$/g, '').replace(/^\.$/, '');
  for (let page = 1; ; page++) {
    const { tree: entries, truncated } = await lab.get<{
      tree: { path: string; type: string; size: number; sha: string }[] | null;
      truncated: boolean;
    }>(at(repo, `/git/trees/${encodeURIComponent(ref)}`), { query: { recursive: true, page, per_page: TREE_PAGE } });
    for (const entry of entries ?? [])
      if (entry.type === 'blob' && (!folder || entry.path === folder || entry.path.startsWith(`${folder}/`)))
        files.push({ path: entry.path, size: entry.size, id: entry.sha });
    if (!truncated || !entries?.length) return files;
  }
};

const decoded = (text: string) => {
  const binary = atob(text.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
};
interface Content {
  type?: string;
  content?: string | null;
}
const read: GitHost<Any>['read'] = async (lab, { repo, path, ref }) => {
  const found = await lab.get<Content>(at(repo, `/contents/${inPath(path)}`), { query: { ref } }).catch((error) => {
    throw missing(error) ? new HttpError(404, `${path} is not in ${repo}`) : error;
  });
  if (Array.isArray(found) || found.type !== 'file') throw new HttpError(404, `${path} is not a file`);
  if (found.content) return decoded(found.content);
  const answer = await lab.fetch(at(repo, `/raw/${inPath(path)}`), { query: { ref } });
  if (!answer.ok) throw new HttpError(answer.status, `${path} is not in ${repo}`);
  return answer.text();
};

const commits: GitHost<Any>['commits'] = async (lab, { repo, ref, path, since = 0, limit = 50 }) => {
  const list = await lab
    .get<Commit[]>(at(repo, '/commits'), {
      query: {
        sha: ref,
        path,
        since: since ? new Date(since).toISOString() : undefined,
        limit,
        stat: false,
        files: false,
        verification: false,
      },
    })
    .catch((error: unknown) => {
      if (missing(error)) return [];
      throw error;
    });
  return list
    .map(({ sha, html_url, commit, parents }) => ({
      id: sha,
      time: timeOf(commit.committer.date) ?? 0,
      title: firstLine(commit.message),
      author: commit.author.name,
      automatic: isRobot(commit.author.name),
      parent: parents?.[0]?.sha,
      link: html_url,
    }))
    .filter(({ time }) => time >= since);
};

const diff: GitHost<Any>['diff'] = async (lab, { repo, commit }) => {
  const answer = await lab.fetch(at(repo, `/git/commits/${encodeURIComponent(commit)}.diff`));
  if (!answer.ok) throw new HttpError(answer.status);
  return answer.text();
};

const currentId = async (lab: Any, repo: string, ref: string, path: string) => {
  const found = await lab.get<{ sha?: string }>(at(repo, `/contents/${inPath(path)}`), { query: { ref }, ok: [404] });
  return found.sha;
};
const operationOf = async (lab: Any, repo: string, ref: string, { path, before, text }: GitWrite) => {
  const sha =
    typeof before === 'string'
      ? await blobOf(lab, before)
      : before === null
        ? undefined
        : await currentId(lab, repo, ref, path);
  if (text === null) return { operation: 'delete', path, sha };
  return { operation: sha ? 'update' : 'create', path, content: encoded(text), sha };
};

const refusalOf = (error: unknown) => {
  if (!(error instanceof HttpError)) return undefined;
  const reason = reasonOf(error) ?? '';
  if (/cannot lock ref|incorrect old value|fast.forward|sha does not match/i.test(reason)) return 'changed';
  if (/protected|cannot commit to repo|not allowed to (push|commit)/i.test(reason)) return 'protected';
  if (/branch already exists/i.test(reason)) return undefined;
  return error.status === 409 || /(file|object) (already exists|does not exist)/i.test(reason) ? 'changed' : undefined;
};
const explain = (error: unknown) => {
  const reason = reasonOf(error);
  return reason ? new Error(reason.charAt(0).toUpperCase() + reason.slice(1)) : error;
};

const commit: GitHost<Any>['commit'] = async (lab, { repo, branch, from = branch, message, files }) => {
  const target = await lab.get<Branch>(at(repo, `/branches/${inPath(from)}`)).catch(async (error: unknown) => {
    if (missing(error) && from === branch && (await lab.get<Repository>(at(repo))).empty) return undefined;
    throw error;
  });
  if (target && from === branch && !target.user_can_push) return { refused: 'protected' };
  const operations = await Promise.all(files.map((file) => operationOf(lab, repo, from, file)));
  try {
    const { commit: made } = await lab.post<{ commit: { sha: string; html_url: string } }>(at(repo, '/contents'), {
      branch: from,
      ...(from === branch ? {} : { new_branch: branch }),
      message,
      files: operations,
    });
    return { id: made.sha, link: made.html_url };
  } catch (error) {
    const refused = refusalOf(error);
    if (refused) return { refused };
    throw explain(error);
  }
};

const propose: GitPulls<Any>['propose'] = async (lab, { repo, branch, into, title, text }) => {
  try {
    const pull = await lab.post<Pull>(at(repo, '/pulls'), { head: branch, base: into, title, body: text });
    return { id: String(pull.number), link: pull.html_url };
  } catch (error) {
    throw explain(error);
  }
};

const mergeStateOf = async (lab: Any, repo: string, found: Pull, checks: GitPull['checks']) => {
  if (!found.mergeable) return { merges: 'conflict' as const, why: 'The files changed in the meantime' };
  const rules = await lab.get<Branch>(at(repo, `/branches/${inPath(found.base.ref)}`));
  if (rules.enable_status_check && checks !== 'passed')
    return { merges: 'blocked' as const, why: checks === 'failed' ? 'A check failed' : 'Checks are not finished' };
  if (rules.required_approvals > 0) {
    const reviews = await lab.get<{ state: string; stale: boolean; dismissed: boolean }[]>(
      at(repo, `/pulls/${found.number}/reviews`),
    );
    const approved = reviews.filter(
      (review) => review.state === 'APPROVED' && !review.stale && !review.dismissed,
    ).length;
    if (approved < rules.required_approvals) return { merges: 'blocked' as const, why: 'A review is required' };
  }
  return { merges: 'yes' as const };
};

const readPull = (lab: Any, repo: string, id: string) => lab.get<Pull>(at(repo, `/pulls/${Number(id)}`));
const pull: GitPulls<Any>['pull'] = async (lab, { repo, id }) => {
  const found = await readPull(lab, repo, id);
  const state = found.merged ? 'merged' : found.state;
  const checks = state === 'open' ? await checksOf(lab, repo, found.head.sha) : undefined;
  return {
    id,
    title: found.title,
    link: found.html_url,
    state,
    branch: found.head.ref,
    into: found.base.ref,
    commit: found.merged ? (found.merge_commit_sha ?? undefined) : undefined,
    checks,
    ...(state === 'open' ? await mergeStateOf(lab, repo, found, checks) : { merges: 'unknown' as const }),
  };
};

const merge: GitPulls<Any>['merge'] = async (lab, { repo, id }) => {
  const [{ default_merge_style = 'merge' }, { head }] = await Promise.all([
    lab.get<Repository>(at(repo)),
    readPull(lab, repo, id),
  ]);
  for (let attempt = 1; ; attempt++) {
    try {
      await lab.post(at(repo, `/pulls/${Number(id)}/merge`), {
        Do: default_merge_style,
        delete_branch_after_merge: true,
        head_commit_id: head.sha,
      });
      break;
    } catch (error) {
      if (!(error instanceof HttpError) || error.status !== 405) throw explain(error);
      const { mergeable } = await readPull(lab, repo, id);
      if (!mergeable && attempt >= 3) throw new Error('The files changed in the meantime');
      if (attempt === 6) throw explain(error);
      await lab.sleep(attempt * 300);
    }
  }
  const { merge_commit_sha } = await readPull(lab, repo, id);
  return { commit: merge_commit_sha ?? head.sha };
};

const close: GitPulls<Any>['close'] = async (lab, { repo, id }) => {
  const { head } = await lab.patch<Pull>(at(repo, `/pulls/${Number(id)}`), { state: 'closed' });
  if (head.ref.startsWith('labstead/')) await lab.delete(at(repo, `/branches/${inPath(head.ref)}`), { ok: [404] });
};

export const pulls: GitPulls<Any> = {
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
  folders: ['.forgejo', '.gitea'],
};
