import { createHash } from 'node:crypto';
import {
  firstLine,
  type GitCommit,
  type GitFile,
  type GitWrite,
  type GitWritten,
  isRobot,
  type RepoAt,
  type RepoCommit,
  type RepoCommits,
  type RepoSeen,
  type RepoServer,
} from '@labstead/sdk';
import { HostError, HttpError } from '@labstead/sdk/runtime';
import type { Work } from '../work.ts';
import { type Ran, runGit } from './program.ts';
import { type Remote, relay } from './relay.ts';
import { remoteAt, waysTo } from './remote.ts';
import type { Copy, Seen, Store } from './store.ts';

const FRESH_MS = 2000;
const FETCH = '3m';
const LOCAL = '30s';
const DEPTH = 500;
const MOST_COMMITS = 200;
const TIDY_AFTER = 100;
const branchName = /^(?!-)(?!.*(?:\.\.|@\{|\/\/|\.lock(?:\/|$)))[^\0-\x20~^:?*[\\\x7f]+(?<![/.])$/;
const fixedId = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

const need = (text: unknown, pattern: RegExp, what: string) => {
  if (typeof text !== 'string' || !pattern.test(text)) throw new HostError('input', `This is not a ${what}`);
  return text;
};
const cleanPath = (path: string) => {
  const clean = path.replace(/^(?:\.?\/+)+|\/+$/g, '').replace(/^\.$/, '');
  if (/(^|\/)\.\.(\/|$)|\0/.test(clean)) throw new HostError('input', 'This is not a path in a repository');
  return clean;
};
const isPerson = (text: string) => text.replace(/[<>\n\r\0]/g, '').trim();
const said = (err: string) =>
  err
    .split('\n')
    .map((line) => line.replace(/^(?:remote:|fatal:|error:|hint:.*)\s*/i, '').trim())
    .filter((line) => line && !/127\.0\.0\.1/.test(line))
    .slice(0, 2)
    .join(' ')
    .slice(0, 300);

class Repo {
  readonly #work: Work;
  readonly #store: Store;
  readonly #name: string;
  readonly #server: RepoServer | undefined;

  constructor(work: Work, store: Store, { repo, server }: RepoAt) {
    this.#work = work;
    this.#store = store;
    this.#name = need(repo, /\S/, 'repository');
    this.#server = server;
  }

  remote(way: string, signal: AbortSignal): Remote {
    return remoteAt(this.#work, way, signal, this.#server);
  }

  copy(): Promise<Copy> {
    const { id, address } = this.#work.context.link;
    return this.#store.copy(
      id,
      `${this.#server?.address ?? address}\0${this.#name.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '')}`,
    );
  }

  async run(copy: Copy, args: string[], more: { input?: string; index?: string; person?: RepoCommit['author'] } = {}) {
    const time = this.#work.within(LOCAL, 30_000);
    try {
      return await runGit(args, { folder: copy.folder, signal: time.signal, ...more });
    } finally {
      time.clear();
    }
  }

  async text(copy: Copy, args: string[], more: Parameters<Repo['run']>[2] = {}): Promise<string> {
    const { code, out, err } = await this.run(copy, args, more);
    if (code !== 0) throw new HostError('service', said(err) || 'git failed');
    return out.toString();
  }

  async talk(copy: Copy, args: string[], writes = false): Promise<Ran> {
    const time = this.#work.within(FETCH, 180_000);
    const release = await this.#work.allowance.requests.enter(time.signal);
    try {
      const ways = waysTo(this.#work, this.#name, this.#server);
      let last: HostError | undefined;
      for (const way of copy.way ? [copy.way] : ways) {
        const passage = await relay.open(this.remote(way, time.signal), writes);
        try {
          const ran = await runGit(args, { folder: copy.folder, signal: time.signal, remote: passage.address });
          if (!passage.fault && (ran.code === 0 || writes)) {
            if (ran.code === 0) copy.way = way;
            return ran;
          }
          last = passage.fault ?? faultOf(ran.err, this.#name);
        } finally {
          passage.close();
        }
        if (last.code !== 'missing') break;
      }
      throw last ?? new HostError('missing');
    } finally {
      release();
      time.clear();
    }
  }

  async look(force = false): Promise<Seen> {
    const copy = await this.copy();
    const before = copy.seen;
    if (!force && before && Date.now() - before.at < FRESH_MS) return before;
    const { out } = await this.talk(copy, ['ls-remote', '--symref', 'origin', 'HEAD', 'refs/heads/*']);
    const heads = new Map<string, string>();
    let branch: string | undefined;
    let head: string | undefined;
    for (const line of out.toString().split('\n')) {
      const [value = '', ref = ''] = line.split('\t');
      if (ref === 'HEAD' && value.startsWith('ref: ')) branch = value.slice('ref: refs/heads/'.length);
      else if (ref === 'HEAD') head = value;
      else if (ref.startsWith('refs/heads/')) heads.set(ref.slice('refs/heads/'.length), value);
    }
    branch ??= ['main', 'master'].find((name) => heads.get(name) === head && head !== undefined);
    branch ??= [...heads].find(([, id]) => id === head)?.[0] ?? heads.keys().next().value ?? 'main';
    copy.seen = { at: Date.now(), branch, heads };
    return copy.seen;
  }

  async has(copy: Copy, id: string): Promise<boolean> {
    return (await this.run(copy, ['cat-file', '-e', `${id}^{commit}`])).code === 0;
  }

  async fetch(copy: Copy, branch: string, id: string): Promise<void> {
    await copy.lock(async () => {
      if (await this.has(copy, id)) return;
      const first = !(await this.text(copy, ['for-each-ref', '--count=1']));
      const get = (depth: string[]) =>
        this.talk(copy, [
          ...['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', '--force', ...depth],
          ...['origin', `+refs/heads/${branch}:refs/heads/${branch}`],
        ]);
      try {
        await get(first ? [`--depth=${DEPTH}`] : []);
      } catch (error) {
        const { code, message } = error as HostError;
        if (!first || !/shallow|dumb/i.test(message)) {
          if (first || code !== 'service') throw error;
          await this.#store.reset(copy);
        }
        await get([]);
      }
      copy.fetches = (copy.fetches ?? 0) + 1;
      if (copy.fetches % TIDY_AFTER === 0) await this.run(copy, ['gc', '--quiet', '--prune=1.day.ago']);
    });
  }

  async at(ref: string | undefined, force = false): Promise<{ copy: Copy; id: string | undefined }> {
    const copy = await this.copy();
    const fixed = ref !== undefined && fixedId.test(ref);
    if (fixed && (await this.has(copy, ref))) return { copy, id: ref };
    const seen = await this.look(force);
    const name = ref && ref !== 'HEAD' && !fixed ? need(ref, branchName, 'branch or commit') : seen.branch;
    const id = seen.heads.get(name);
    if (id) await this.fetch(copy, name, id);
    if (!fixed) return { copy, id };
    for (const [other, head] of seen.heads) {
      if (await this.has(copy, ref)) return { copy, id: ref };
      await this.fetch(copy, other, head);
    }
    return { copy, id: (await this.has(copy, ref)) ? ref : undefined };
  }
}

const faultOf = (err: string, name: string): HostError => {
  if (/Authentication failed|could not read Username|error: 401/i.test(err)) return new HostError('login');
  if (/error: 403/.test(err)) return new HostError('denied', `There is no permission to use ${name}`);
  if (/not found|error: 404|does not appear|hung up unexpectedly|not valid: is this a git repository/i.test(err))
    return new HostError('missing', `There is no repository ${name}`);
  return new HostError('service', said(err) || 'The repository does not answer');
};

interface Entry {
  mode: string;
  type: string;
  id: string;
  size: number;
  path: string;
}
const readEntries = (text: string): Entry[] =>
  text
    .split('\0')
    .filter(Boolean)
    .map((line) => {
      const at = line.indexOf('\t');
      const [mode = '', type = '', id = '', size = '0'] = line.slice(0, at).split(/ +/);
      return { mode, type, id, size: Number(size) || 0, path: line.slice(at + 1) };
    });

const blobId = (text: string, length: number) =>
  createHash(length === 64 ? 'sha256' : 'sha1')
    .update(`blob ${Buffer.byteLength(text)}\0${text}`)
    .digest('hex');

export const createRepoCalls = (store: Store) => {
  const open = (work: Work, at: RepoAt) => new Repo(work, store, at);

  return {
    async look(work: Work, { fresh, ...at }: RepoAt & { fresh?: boolean }): Promise<RepoSeen | null> {
      try {
        const { branch, heads } = await open(work, at).look(fresh);
        return { branch, empty: heads.size === 0, commit: heads.get(branch) ?? null };
      } catch (error) {
        if (error instanceof HostError && error.code === 'missing' && !/program git/.test(error.message)) return null;
        throw error;
      }
    },
    async writes(work: Work, at: RepoAt): Promise<boolean> {
      const one = open(work, at);
      const copy = await one.copy();
      if (!copy.way) await one.look();
      const time = work.within('20s', 20_000);
      try {
        const remote = one.remote(copy.way!, time.signal);
        if (remote.kind === 'web') {
          const asked = { method: 'GET', path: '/info/refs?service=git-receive-pack', headers: {} };
          const { status, type, body } = await remote.ask(asked);
          body.destroy();
          return status === 200 && /receive-pack-advertisement/.test(type ?? '');
        }
        const line = await remote.open('git-receive-pack');
        line.on('error', () => {});
        line.end('0000');
        line.resume();
        return true;
      } catch (error) {
        if (error instanceof HostError && ['denied', 'missing', 'service', 'login'].includes(error.code)) return false;
        throw error;
      } finally {
        time.clear();
      }
    },
    async tree(work: Work, { ref, path = '', ...at }: RepoAt & { ref?: string; path?: string }): Promise<GitFile[]> {
      const one = open(work, at);
      const folder = cleanPath(path);
      const { copy, id } = await one.at(ref);
      if (!id) return missingRef(ref, at.repo);
      const args = ['ls-tree', '-r', '-z', '-l', '--full-tree', id, ...(folder ? ['--', folder] : [])];
      return readEntries(await one.text(copy, args))
        .filter(({ type }) => type === 'blob')
        .map(({ path: name, size, id: blob }) => ({ path: name, size, id: blob }));
    },
    async read(work: Work, { path, ref, ...at }: RepoAt & { path: string; ref?: string }): Promise<string> {
      const one = open(work, at);
      const file = cleanPath(path);
      const { copy, id } = await one.at(ref);
      const ran = id && file ? await one.run(copy, ['cat-file', 'blob', `${id}:${file}`]) : undefined;
      if (ran?.code !== 0) throw new HttpError(404, `${file} is not in ${at.repo}`);
      return ran.out.toString();
    },
    async commits(work: Work, { ref, path = '', since = 0, limit = 50, ...at }: RepoCommits): Promise<GitCommit[]> {
      const one = open(work, at);
      const folder = cleanPath(path);
      const { copy, id } = await one.at(ref);
      if (!id) return [];
      const edges = await store.edges(copy);
      const text = await one.text(copy, [
        ...['log', '-z', '--format=%H%x1f%P%x1f%ct%x1f%an%x1f%s', `-n${Math.min(Math.max(1, limit), MOST_COMMITS)}`],
        ...(since ? [`--since=${Math.floor(since / 1000)}`] : []),
        ...[id, '--', ...(folder ? [folder] : [])],
      ]);
      return text
        .split('\0')
        .filter(Boolean)
        .map((line) => line.split('\x1f'))
        .filter(([commit = '']) => !folder || !edges.has(commit))
        .map(([commit = '', parents = '', time = '0', author = '', title = '']) => ({
          ...{ id: commit, time: Number(time) * 1000, title, author, automatic: isRobot(author) },
          ...(parents ? { parent: parents.split(' ')[0]! } : {}),
        }))
        .filter(({ time }) => time >= since);
    },
    async diff(work: Work, { commit, ...at }: RepoAt & { commit: string }): Promise<string> {
      const one = open(work, at);
      const { copy, id } = await one.at(need(commit, /^[0-9a-f]{40,64}$/, 'commit'));
      if (!id) throw new HttpError(404, `${commit.slice(0, 8)} is not in ${at.repo}`);
      const plain = ['--no-ext-diff', '--no-textconv', '--no-renames', '--no-color'];
      return one.text(copy, ['show', '--format=', '--first-parent', '-m', '--root', ...plain, id]);
    },
    async commit(
      work: Work,
      { branch, from = branch, message, files, author, ...at }: RepoCommit,
    ): Promise<GitWritten> {
      const one = open(work, at);
      need(branch, branchName, 'branch');
      need(from, branchName, 'branch');
      const wanted = files.map((file) => ({ ...file, path: cleanPath(file.path) }));
      const { copy, id: base } = await one.at(from, true);
      const isEmpty = (await one.look()).heads.size === 0;
      if (!base && !(isEmpty && from === branch)) return missingRef(from, at.repo);
      return copy.lock(async () => {
        const entries = new Map(
          base
            ? readEntries(
                await one.text(copy, [
                  'ls-tree',
                  '-r',
                  '-z',
                  '--full-tree',
                  base,
                  '--',
                  ...wanted.map(({ path }) => path),
                ]),
              ).map((entry) => [entry.path, entry])
            : [],
        );
        const changed = wanted.some(({ path, before }) => {
          const now = entries.get(path)?.id ?? null;
          if (before === undefined) return false;
          return now !== (before === null ? null : blobId(before, now?.length ?? 40));
        });
        if (changed) return { refused: 'changed' };
        const index = await store.scratch(copy);
        try {
          const lines = await Promise.all(wanted.map((file) => indexLine(one, copy, file, entries.get(file.path))));
          if (base) await one.text(copy, ['read-tree', base], { index: index.path });
          await one.text(copy, ['update-index', '-z', '--index-info'], { index: index.path, input: lines.join('') });
          const tree = (await one.text(copy, ['write-tree'], { index: index.path })).trim();
          const person = { name: isPerson(author.name) || 'Labstead', email: isPerson(author.email) };
          const made = (
            await one.text(copy, ['commit-tree', tree, ...(base ? ['-p', base] : []), '-F', '-'], {
              ...{ input: message, person },
            })
          ).trim();
          return await push(one, copy, { made, branch, expected: from === branch ? (base ?? '') : '' });
        } finally {
          await index.remove();
        }
      });
    },
  };
};

const missingRef = (ref: string | undefined, repo: string): never => {
  throw new HttpError(404, ref ? `There is no branch ${ref} in ${repo}` : `${repo} is empty`);
};

const indexLine = async (one: Repo, copy: Copy, { path, text }: GitWrite, now: Entry | undefined) => {
  if (text === null) return `0 ${'0'.repeat(now?.id.length ?? 40)}\t${path}\0`;
  const blob = (await one.text(copy, ['hash-object', '-w', '--stdin'], { input: text })).trim();
  return `${now?.mode ?? '100644'} ${blob}\t${path}\0`;
};

const push = async (
  one: Repo,
  copy: Copy,
  { made, branch, expected }: { made: string; branch: string; expected: string },
): Promise<GitWritten> => {
  const ref = `refs/heads/${branch}`;
  const args = [
    'push',
    '--porcelain',
    '--no-verify',
    `--force-with-lease=${ref}:${expected}`,
    'origin',
    `${made}:${ref}`,
  ];
  const { code, out, err } = await one.talk(copy, args, true);
  copy.seen = undefined;
  if (code === 0) {
    await one.text(copy, ['update-ref', ref, made]);
    return { id: made };
  }
  const line = out
    .toString()
    .split('\n')
    .find((text) => text.startsWith('!'));
  const reason = `${line ?? ''}`;
  if (
    /stale info|fetch first|non-fast-forward|cannot lock ref|failed to (?:update|lock) ref|already exists/i.test(reason)
  )
    return { refused: 'changed' };
  if (line && /remote rejected/i.test(reason)) return { refused: 'protected', why: firstLine(said(err)) };
  throw faultOf(err, branch);
};
