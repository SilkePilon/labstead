import {
  firstLine,
  type GitHost,
  type GitPull,
  type GitPulls,
  type GitWritten,
  HttpError,
  isRobot,
  repoAddress,
} from '@labstead/sdk';
import {
  type Any,
  at,
  type Commit,
  checksOf,
  explain,
  inPath,
  load,
  loadText,
  type Pull,
  type Repository,
  reasonOf,
  send,
  timeOf,
} from './api.ts';

const OWN_BRANCH = 'labstead/';
const length = (text: string) => new TextEncoder().encode(text).length;
const blobOf = (lab: Any, text: string) => lab.hash('sha1', `blob ${length(text)}\0${text}`);
const isMissing = (error: unknown) => error instanceof HttpError && error.status === 404;
const isEmpty = (error: unknown) =>
  error instanceof HttpError && error.status === 409 && /repository is empty/i.test(error.text);
const hosts = (lab: Any) => {
  const own = repoAddress(`${lab.config.address ?? 'https://api.github.com'}/x`)?.host ?? '';
  return own === 'api.github.com'
    ? ['github.com', 'www.github.com', 'ssh.github.com', own]
    : [own, own.replace(/^api\./, '')];
};

const RIGHTS_MS = 10 * 60_000;
const rights = new Map<string, { at: number; allowed: Promise<boolean> }>();
const askRights = async (lab: Any, repo: string) => {
  const { status, headers } = await lab.fetch(at(repo, '/git/refs'), { method: 'POST', json: {} });
  const scopes = headers['x-oauth-scopes'];
  if (scopes) return /\b(?:repo|public_repo)\b/.test(scopes);
  return status !== 403;
};
const mayWrite = (lab: Any, repo: string) => {
  const known = rights.get(repo);
  if (known && Date.now() - known.at < RIGHTS_MS) return known.allowed;
  const allowed = askRights(lab, repo);
  rights.set(repo, { at: Date.now(), allowed });
  allowed.catch(() => rights.delete(repo));
  return allowed;
};

const find: GitHost<Any>['find'] = async (lab, { address }) => {
  const asked = repoAddress(address);
  const repo = asked?.path.split('/').slice(0, 2).join('/');
  if (!asked || !repo?.includes('/') || !hosts(lab).includes(asked.host)) return null;
  const found = await load<Repository>(lab, at(repo)).catch((error: unknown) => {
    if (isMissing(error)) return null;
    throw error;
  });
  if (!found) return null;
  const open = Boolean(found.permissions?.push) && !found.archived;
  return {
    ...{ repo: found.full_name, branch: found.default_branch, link: found.html_url, sure: true },
    writes: open && (await mayWrite(lab, found.full_name)),
  };
};

interface Entry {
  path: string;
  type: string;
  size?: number;
  sha: string;
}
const readTree = (lab: Any, repo: string, ref: string, deep: boolean) =>
  load<{ tree: Entry[]; truncated: boolean }>(lab, at(repo, `/git/trees/${inPath(ref)}`), {
    query: { recursive: deep ? 1 : undefined },
  });

const tree: GitHost<Any>['tree'] = async (lab, { repo, ref = 'HEAD', path = '' }) => {
  const folder = path.replace(/^\.?\/+|\/+$/g, '').replace(/^\.$/, '');
  const files = (list: Entry[], start: string) =>
    list
      .filter(({ type }) => type === 'blob')
      .map((entry) => ({ path: start + entry.path, size: entry.size ?? 0, id: entry.sha }));
  const all = await readTree(lab, repo, ref, true);
  if (!all.truncated)
    return files(all.tree, '').filter((file) => !folder || file.path === folder || file.path.startsWith(`${folder}/`));
  let sha = ref;
  for (const name of folder ? folder.split('/') : []) {
    const entry = (await readTree(lab, repo, sha, false)).tree.find((one) => one.path === name);
    if (!entry) return [];
    if (entry.type === 'blob') return [{ path: folder, size: entry.size ?? 0, id: entry.sha }];
    sha = entry.sha;
  }
  const part = await readTree(lab, repo, sha, true);
  if (part.truncated) throw new Error(`${repo} has too many files. Name a folder`);
  return files(part.tree, folder ? `${folder}/` : '');
};

const fromBase64 = (text: string) => {
  const binary = atob(text.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
};
const read: GitHost<Any>['read'] = (lab, { repo, path, ref }) =>
  load<{ type: string; encoding?: string; content?: string }, string>(lab, at(repo, `/contents/${inPath(path)}`), {
    query: { ref },
    pick: (found) => {
      if (Array.isArray(found) || found.type !== 'file') throw new HttpError(404, `${path} is not a file`);
      if (found.encoding !== 'base64') throw new HttpError(413, `${path} is larger than 1 MB`);
      return fromBase64(found.content ?? '');
    },
  });

const commits: GitHost<Any>['commits'] = (lab, { repo, ref, path, since = 0, limit = 50 }) =>
  load(lab, at(repo, '/commits'), {
    query: {
      sha: ref,
      path: path || undefined,
      since: since ? new Date(Math.floor(since / 86_400_000) * 86_400_000).toISOString() : undefined,
      per_page: Math.min(limit, 100),
    },
    pick: (all: Commit[]) =>
      all
        .map(({ sha, html_url, commit, author, parents }) => ({
          id: sha,
          time: timeOf(commit.committer?.date) ?? 0,
          title: firstLine(commit.message),
          author: commit.author?.name,
          automatic: author?.type === 'Bot' || isRobot(commit.author?.name),
          parent: parents[0]?.sha,
          link: html_url,
        }))
        .filter(({ time }) => time >= since),
  });

const diff: GitHost<Any>['diff'] = (lab, { repo, commit }) =>
  loadText(lab, at(repo, `/commits/${inPath(commit)}`), 'application/vnd.github.diff');

const refused = (error: unknown): GitWritten => {
  const reason = reasonOf(error) ?? '';
  if (/protected|rule violations|ruleset|must be made through a pull request/i.test(reason))
    return { refused: 'protected' };
  if (/not a fast.forward|reference cannot be updated|expected .* but/i.test(reason)) return { refused: 'changed' };
  if (error instanceof HttpError && error.status === 409) return { refused: 'changed' };
  throw explain(error);
};
const currentId = async (
  lab: Any,
  repo: string,
  root: string,
  path: string,
): Promise<{ id: string; mode: string } | undefined> => {
  let sha = root;
  const names = path.split('/');
  for (const [index, name] of names.entries()) {
    const { tree: entries } = await load<{ tree: (Entry & { mode: string })[] }>(lab, at(repo, `/git/trees/${sha}`));
    const entry = entries.find((one) => one.path === name);
    if (!entry) return undefined;
    if (index === names.length - 1) return entry.type === 'blob' ? { id: entry.sha, mode: entry.mode } : undefined;
    sha = entry.sha;
  }
  return undefined;
};

const toBase64 = (text: string) => {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
};
const start: GitHost<Any>['commit'] = async (lab, { repo, branch, message, files }) => {
  const [first, ...rest] = files.filter(({ text }) => text !== null);
  if (!first || files.some(({ before }) => typeof before === 'string')) return { refused: 'changed' };
  const made = await send<{ commit: { sha: string; html_url: string } }>(
    lab,
    'PUT',
    at(repo, `/contents/${inPath(first.path)}`),
    { message, content: toBase64(first.text!), branch },
  );
  return rest.length
    ? commit(lab, { repo, branch, message, files: rest })
    : { id: made.commit.sha, link: made.commit.html_url };
};

const commit: GitHost<Any>['commit'] = async (lab, { repo, branch, from = branch, message, files }) => {
  const head = await send<{ object: { sha: string } }>(lab, 'GET', at(repo, `/git/ref/heads/${inPath(from)}`)).catch(
    (error: unknown) => {
      if (isEmpty(error) && from === branch) return undefined;
      throw error;
    },
  );
  if (!head) return start(lab, { repo, branch, message, files });
  const parent = head.object.sha;
  const { tree: root } = await send<{ tree: { sha: string } }>(lab, 'GET', at(repo, `/git/commits/${parent}`));
  const now = await Promise.all(files.map(({ path }) => currentId(lab, repo, root.sha, path)));
  const before = await Promise.all(
    files.map((file) => (typeof file.before === 'string' ? blobOf(lab, file.before) : file.before)),
  );
  if (files.some((_, index) => before[index] !== undefined && (now[index]?.id ?? null) !== before[index]))
    return { refused: 'changed' };
  try {
    const entries = files.map(({ path, text }, index) => {
      const entry = { path, mode: now[index]?.mode ?? '100644', type: 'blob' };
      return text === null ? { ...entry, sha: null } : { ...entry, content: text };
    });
    const made = await send<{ sha: string }>(lab, 'POST', at(repo, '/git/trees'), {
      base_tree: root.sha,
      tree: entries,
    });
    const written = await send<{ sha: string; html_url: string }>(lab, 'POST', at(repo, '/git/commits'), {
      message,
      tree: made.sha,
      parents: [parent],
    });
    if (branch === from)
      await send(lab, 'PATCH', at(repo, `/git/refs/heads/${inPath(branch)}`), { sha: written.sha, force: false });
    else await send(lab, 'POST', at(repo, '/git/refs'), { ref: `refs/heads/${branch}`, sha: written.sha });
    return { id: written.sha, link: written.html_url };
  } catch (error) {
    return refused(error);
  }
};

const propose: GitPulls<Any>['propose'] = async (lab, { repo, branch, into, title, text }) => {
  try {
    const pull = await send<Pull>(lab, 'POST', at(repo, '/pulls'), { title, body: text, head: branch, base: into });
    return { id: String(pull.number), link: pull.html_url };
  } catch (error) {
    throw explain(error);
  }
};

const mergesOf = (
  { mergeable, mergeable_state, draft }: Pull,
  checks: GitPull['checks'],
): Pick<GitPull, 'merges' | 'why'> => {
  if (draft || mergeable_state === 'draft') return { merges: 'blocked', why: 'This pull request is a draft' };
  if (mergeable === false || mergeable_state === 'dirty')
    return { merges: 'conflict', why: 'The files changed in the meantime' };
  if (mergeable === null || mergeable === undefined) return { merges: 'unknown' };
  if (mergeable_state === 'behind')
    return { merges: 'blocked', why: 'The branch is behind and has to be updated first' };
  if (mergeable_state !== 'blocked') return { merges: 'yes' };
  const why =
    checks === 'failed'
      ? 'A check failed'
      : checks === 'running'
        ? 'Checks are not finished'
        : 'A review or check is required';
  return { merges: 'blocked', why };
};
const readPull = (lab: Any, repo: string, id: string) => load<Pull>(lab, at(repo, `/pulls/${Number(id)}`));
const pull: GitPulls<Any>['pull'] = async (lab, { repo, id }) => {
  let found = await readPull(lab, repo, id);
  for (let attempt = 1; found.state === 'open' && found.mergeable == null && attempt <= 4; attempt++) {
    await lab.sleep(attempt * 500);
    found = await readPull(lab, repo, id);
  }
  const open = found.state === 'open';
  const checks = open ? await checksOf(lab, repo, found.head.sha) : undefined;
  return {
    id,
    title: found.title,
    link: found.html_url,
    state: found.merged_at ? 'merged' : found.state,
    branch: found.head.ref,
    into: found.base.ref,
    commit: found.merged_at ? (found.merge_commit_sha ?? undefined) : undefined,
    checks,
    ...(open ? mergesOf(found, checks) : { merges: 'unknown' as const }),
  };
};

const removeBranch = async (lab: Any, repo: string, { head }: Pull) => {
  if (!head.ref.startsWith(OWN_BRANCH) || head.repo?.full_name !== repo) return;
  await send(lab, 'DELETE', at(repo, `/git/refs/heads/${inPath(head.ref)}`)).catch((error: unknown) => {
    if (!(error instanceof HttpError) || error.status !== 422) lab.log('The branch was not removed', head.ref);
  });
};
const merge: GitPulls<Any>['merge'] = async (lab, { repo, id }) => {
  const [settings, found] = await Promise.all([load<Repository>(lab, at(repo)), readPull(lab, repo, id)]);
  const method =
    settings.allow_merge_commit !== false ? 'merge' : settings.allow_squash_merge !== false ? 'squash' : 'rebase';
  const name = found.head.ref.startsWith(OWN_BRANCH) && settings.allow_squash_merge !== false ? 'squash' : method;
  try {
    const { sha } = await send<{ sha: string }>(lab, 'PUT', at(repo, `/pulls/${found.number}/merge`), {
      merge_method: name,
      sha: found.head.sha,
    });
    await removeBranch(lab, repo, found);
    return { commit: sha };
  } catch (error) {
    throw explain(error);
  }
};
const close: GitPulls<Any>['close'] = async (lab, { repo, id }) => {
  try {
    await removeBranch(
      lab,
      repo,
      await send<Pull>(lab, 'PATCH', at(repo, `/pulls/${Number(id)}`), { state: 'closed' }),
    );
  } catch (error) {
    throw explain(error);
  }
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
  folders: ['.github'],
};
