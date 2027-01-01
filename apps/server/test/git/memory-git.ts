import { createHash } from 'node:crypto';
import type { GitWrite } from '@labstead/sdk';
import { linesOf } from '../../src/git/lines.ts';

type Files = Record<string, string>;
interface Commit {
  id: string;
  time: number;
  title: string;
  author: string;
  parent?: string;
  files: Files;
}
interface Pull {
  id: string;
  title: string;
  branch: string;
  into: string;
  state: 'open' | 'merged' | 'closed';
  commit?: string;
  blocked?: string;
  base: Files;
}

export class MemoryGit {
  readonly name: string;
  readonly branches = new Map<string, string>();
  readonly commits = new Map<string, Commit>();
  readonly pulls: Pull[] = [];
  writes = true;
  closed = false;
  before?: () => void;
  #time = Date.now() - 20 * 86_400_000;

  constructor(name: string, files: Files) {
    this.name = name;
    this.push('first', files);
  }

  files(ref = 'main'): Files {
    const commit = this.commits.get(this.branches.get(ref) ?? ref.replace(/~1$/, ''));
    if (!commit) throw new Error(`no ${ref}`);
    return commit.files;
  }
  get head() {
    return this.branches.get('main')!;
  }
  push(
    title: string,
    change: Record<string, string | null>,
    { branch = 'main', author = 'Alex', time }: { branch?: string; author?: string; time?: number } = {},
  ) {
    const parent = this.branches.get(branch);
    const files = { ...(parent ? this.commits.get(parent)!.files : {}) };
    for (const [path, text] of Object.entries(change))
      if (text === null) delete files[path];
      else files[path] = text;
    this.#time = time ?? this.#time + 1000;
    const id = createHash('sha1')
      .update(`${this.commits.size}${title}${JSON.stringify(files)}`)
      .digest('hex');
    this.commits.set(id, { id, time: this.#time, title, author, ...(parent ? { parent } : {}), files });
    this.branches.set(branch, id);
    return id;
  }
  merge(id: string, time = Date.now()) {
    const pull = this.pulls.find((one) => one.id === id)!;
    const changed = Object.fromEntries(
      Object.entries(this.files(pull.branch)).filter(([path, text]) => pull.base[path] !== text),
    );
    pull.state = 'merged';
    pull.commit = this.push(`${pull.title} (#${id})`, changed, { time });
    return pull.commit;
  }
  isClashing(pull: Pull) {
    const [now, ours] = [this.files(pull.into), this.files(pull.branch)];
    return Object.keys(ours).some((path) => ours[path] !== pull.base[path] && now[path] !== pull.base[path]);
  }

  readonly answers: Record<string, (args: any) => unknown> = {
    find: ({ address }) =>
      address.replace(/\.git$/, '').endsWith(this.name)
        ? {
            repo: this.name,
            branch: 'main',
            link: `https://git.example.com/${this.name}`,
            writes: this.writes,
            sure: true,
          }
        : null,
    tree: ({ ref, path = '' }) =>
      Object.entries(this.files(ref))
        .filter(([name]) => name.startsWith(path))
        .map(([name, text]) => ({ path: name, size: text.length })),
    read: ({ path, ref }) => {
      const text = this.files(ref)[path];
      if (text === undefined) throw new Error(`no ${path}`);
      return text;
    },
    commit: ({
      branch,
      from = branch,
      message,
      files,
    }: {
      branch: string;
      from?: string;
      message: string;
      files: GitWrite[];
    }) => {
      const first = this.before;
      this.before = undefined;
      first?.();
      if (this.closed && branch === 'main') return { refused: 'protected' };
      const now = this.files(from);
      if (files.some(({ path, before }) => (now[path] ?? null) !== before)) return { refused: 'changed' };
      if (from !== branch) this.branches.set(branch, this.branches.get(from)!);
      const change = Object.fromEntries(files.map(({ path, text }) => [path, text]));
      const id = this.push(message.split('\n')[0]!, change, { branch, time: Date.now() });
      return { id, link: `https://git.example.com/${this.name}/commit/${id}` };
    },
    propose: ({ branch, into, title }) => {
      const id = String(this.pulls.length + 1);
      this.pulls.push({ id, title, branch, into, state: 'open', base: this.files(into) });
      return { id, link: `https://git.example.com/${this.name}/pulls/${id}` };
    },
    pull: ({ id }) => {
      const pull = this.pulls.find((one) => one.id === id)!;
      const merges = pull.blocked ? 'blocked' : pull.state === 'open' && this.isClashing(pull) ? 'conflict' : 'yes';
      return { ...pull, link: '', merges, why: pull.blocked };
    },
    merge: ({ id }) => ({ commit: this.merge(id) }),
    close: ({ id }) => void (this.pulls.find((one) => one.id === id)!.state = 'closed'),
    commits: ({ ref = 'main', path = '', since = 0 }) => {
      const list: object[] = [];
      for (
        let at = this.commits.get(this.branches.get(ref)!);
        at;
        at = at.parent ? this.commits.get(at.parent) : undefined
      ) {
        const old = at.parent ? this.commits.get(at.parent)!.files : {};
        const touched = new Set([...Object.keys(old), ...Object.keys(at.files)]);
        if (at.time >= since && [...touched].some((name) => name.startsWith(path) && old[name] !== at!.files[name])) {
          const { files: _files, ...shown } = at;
          list.push({ ...shown, link: `https://git.example.com/${this.name}/commit/${at.id}` });
        }
      }
      return list;
    },
    diff: ({ commit }) => {
      const now = this.commits.get(commit)!;
      const old = now.parent ? this.commits.get(now.parent)!.files : {};
      return [...new Set([...Object.keys(old), ...Object.keys(now.files)])]
        .filter((path) => old[path] !== now.files[path])
        .map((path) => {
          const lines = linesOf(old[path] ?? '', now.files[path] ?? '');
          const count = (side: string) => lines.filter((line) => line.side !== side).length;
          const from = old[path] === undefined ? '/dev/null' : `a/${path}`;
          const to = now.files[path] === undefined ? '/dev/null' : `b/${path}`;
          return `diff --git a/${path} b/${path}\n--- ${from}\n+++ ${to}\n@@ -1,${count('+')} +1,${count('-')} @@\n${lines.map(({ side, text }) => side + text).join('\n')}\n`;
        })
        .join('');
    },
  };
}
