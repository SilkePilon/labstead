import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import requests from './requests.json' with { type: 'json' };

type Json = any;
interface File {
  sha: string;
  mode: string;
  text: string;
}
type Files = Record<string, File>;
interface Commit {
  sha: string;
  message: string;
  files: Files;
  parents: string[];
  date: string;
}
interface Pull {
  number: number;
  title: string;
  head: string;
  base: string;
  start: string;
  state: 'open' | 'closed';
  merged: string | null;
  seen: number;
}
interface Rule {
  query: string[];
  body?: Record<string, unknown>;
  required?: string[];
}
const rules = requests.calls as Record<string, Rule>;
const DATE = '2027-01-01T02:00:00Z';
const hash = (text: string) => createHash('sha1').update(text).digest('hex');
export const blob = (text: string) => hash(`blob ${Buffer.byteLength(text)}\0${text}`);

export class FakeGitHub {
  readonly repo = 'alex/homelab';
  readonly commits = new Map<string, Commit>();
  readonly refs = new Map<string, string>();
  readonly pulls: Pull[] = [];
  readonly sent: string[] = [];
  readonly problems: string[] = [];
  readonly answers: [string, number, Json][] = [];
  protected = false;
  fineGrained = true;
  limited = false;
  runs: Json[] = [];
  #trees = new Map<string, Files>();
  #server = createServer((request, response) => {
    void this.#answer(request).then(([status, body, headers]) => {
      const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
      const etag = `"${hash(text)}"`;
      if (request.method === 'GET' && status === 200 && request.headers['if-none-match'] === etag)
        return response.writeHead(304, { etag }).end();
      response.writeHead(status, { 'content-type': 'application/json', etag, ...headers }).end(text);
    });
  });

  async start() {
    this.push('feat: first apps', { 'README.md': '# Homelab\n' });
    await new Promise<void>((done) => this.#server.listen(0, '127.0.0.1', done));
    return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
  }
  stop() {
    this.#server.closeAllConnections();
    return new Promise((done) => this.#server.close(done));
  }
  files(ref = 'main') {
    return this.commits.get(this.refs.get(ref) ?? ref)?.files ?? {};
  }
  push(message: string, change: Record<string, string>, branch = 'main') {
    const parent = this.refs.get(branch);
    const files = { ...(parent ? this.commits.get(parent)!.files : {}) };
    for (const [path, text] of Object.entries(change)) files[path] = { sha: blob(text), mode: '100644', text };
    const sha = this.#commit(message, files, parent ? [parent] : []);
    this.refs.set(branch, sha);
    return sha;
  }
  #commit(message: string, files: Files, parents: string[]) {
    const sha = hash(`${this.commits.size} ${message} ${JSON.stringify(files)}`);
    this.commits.set(sha, { sha, message, files, parents, date: new Date().toISOString() });
    return sha;
  }
  #tree(files: Files) {
    const sha = hash(JSON.stringify(Object.entries(files).sort()));
    this.#trees.set(sha, files);
    return sha;
  }
  #repository() {
    return {
      full_name: this.repo,
      html_url: `https://github.com/${this.repo}`,
      default_branch: 'main',
      private: true,
      archived: false,
      disabled: false,
      pushed_at: new Date().toISOString(),
      open_issues_count: this.pulls.filter(({ state }) => state === 'open').length,
      permissions: { admin: true, push: true, pull: true },
      allow_merge_commit: true,
      allow_squash_merge: true,
      allow_rebase_merge: true,
    };
  }
  #shown(pull: Pull) {
    const start = this.commits.get(pull.start)!.files;
    const [ours, theirs] = [this.files(pull.head), this.files(pull.base)];
    const clash = Object.keys(ours).some(
      (path) => ours[path]!.sha !== start[path]?.sha && theirs[path]?.sha !== start[path]?.sha,
    );
    return {
      number: pull.number,
      title: pull.title,
      html_url: `https://github.com/${this.repo}/pull/${pull.number}`,
      state: pull.state,
      merged_at: pull.merged ? DATE : null,
      merge_commit_sha: pull.merged,
      mergeable: pull.state !== 'open' || pull.seen++ === 0 ? null : !clash,
      mergeable_state: pull.state !== 'open' ? 'unknown' : clash ? 'dirty' : 'clean',
      draft: false,
      created_at: DATE,
      user: { login: 'alex' },
      head: { ref: pull.head, sha: this.refs.get(pull.head) ?? pull.start, repo: { full_name: this.repo } },
      base: { ref: pull.base },
    };
  }
  #listed(pull: Pull) {
    const { mergeable: _mergeable, mergeable_state: _state, ...shown } = this.#shown(pull);
    return shown;
  }
  #view(commit: Commit) {
    return {
      sha: commit.sha,
      html_url: `https://github.com/${this.repo}/commit/${commit.sha}`,
      commit: {
        message: commit.message,
        author: { name: 'Alex', date: commit.date },
        committer: { name: 'Alex', date: commit.date },
      },
      author: { login: 'alex', type: 'User' },
      parents: commit.parents.map((sha) => ({ sha })),
    };
  }
  async #answer(request: IncomingMessage): Promise<[number, Json?, Record<string, string>?]> {
    const url = new URL(request.url!, 'http://x');
    const method = request.method!;
    let text = '';
    for await (const chunk of request) text += chunk;
    const body = text ? JSON.parse(text) : undefined;
    this.sent.push(`${method} ${url.pathname}`);
    if (request.headers.authorization !== 'Bearer demo-key') return [401, { message: 'Bad credentials' }];
    if (this.limited)
      return [
        403,
        { message: 'API rate limit exceeded' },
        { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.ceil(Date.now() / 1000) + 60) },
      ];
    const place = `/repos/${this.repo}`;
    const path = url.pathname.startsWith(place) ? url.pathname.slice(place.length) : url.pathname;
    const known = this.#routes.find(([name, match]) => name.startsWith(`${method} `) && match.test(path));
    if (!known) return [404, { message: 'Not Found' }];
    const [name, match, run] = known;
    if (body && !Object.keys(body).length && rules[name]?.required) return [422, { message: 'Invalid request.' }];
    this.#check(name, url, body);
    const answer = run(match.exec(path)!.slice(1).map(decodeURIComponent), body, url.searchParams, request);
    if (answer[0] < 300) this.answers.push([name, answer[0], answer[1]]);
    return answer;
  }
  #check(name: string, url: URL, body: Json) {
    const rule = rules[name]!;
    for (const key of url.searchParams.keys())
      if (!rule.query.includes(key)) this.problems.push(`${name} has no query ${key}`);
    for (const key of Object.keys(body ?? {})) if (!rule.body?.[key]) this.problems.push(`${name} has no field ${key}`);
    for (const key of rule.required ?? []) if (body?.[key] === undefined) this.problems.push(`${name} needs ${key}`);
  }
  #routes: [
    string,
    RegExp,
    (parts: string[], body: Json, query: URLSearchParams, request: IncomingMessage) => [number, Json?],
  ][] = [
    ['GET /user', /^\/user$/, () => [200, { login: 'alex' }]],
    ['GET /user/repos', /^\/user\/repos$/, () => [200, [this.#repository()]]],
    ['GET /repos/{owner}/{repo}', /^$/, () => [200, this.#repository()]],
    [
      'GET /repos/{owner}/{repo}/git/trees/{tree_sha}',
      /^\/git\/trees\/(.+)$/,
      ([ref], _body, query) => {
        const files =
          this.#trees.get(ref!) ?? this.commits.get(this.refs.get(ref === 'HEAD' ? 'main' : ref!) ?? ref!)?.files;
        if (!files) return [404, { message: 'Not Found' }];
        const entry = (path: string, { sha, mode, text }: File) => ({
          path,
          mode,
          type: 'blob',
          size: Buffer.byteLength(text),
          sha,
        });
        if (query.get('recursive'))
          return [
            200,
            { sha: ref, truncated: false, tree: Object.entries(files).map(([path, file]) => entry(path, file)) },
          ];
        const folders = new Map<string, Files>();
        const own: Json[] = [];
        for (const [path, file] of Object.entries(files)) {
          const [first, ...rest] = path.split('/') as [string, ...string[]];
          if (rest.length) folders.set(first, { ...folders.get(first), [rest.join('/')]: file });
          else own.push(entry(first, file));
        }
        for (const [path, inside] of folders) own.push({ path, mode: '040000', type: 'tree', sha: this.#tree(inside) });
        return [200, { sha: ref, truncated: false, tree: own }];
      },
    ],
    [
      'GET /repos/{owner}/{repo}/contents/{path}',
      /^\/contents\/(.+)$/,
      ([path], _body, query) => {
        const file = this.files(query.get('ref') ?? 'main')[path!];
        if (!file) return [404, { message: 'Not Found' }];
        const content = Buffer.from(file.text).toString('base64').replace(/.{60}/g, '$&\n');
        return [
          200,
          { type: 'file', encoding: 'base64', size: file.text.length, name: path, path, sha: file.sha, content },
        ];
      },
    ],
    [
      'GET /repos/{owner}/{repo}/commits',
      /^\/commits$/,
      (_parts, _body, query) => {
        const list: Json[] = [];
        for (
          let at = this.commits.get(this.refs.get(query.get('sha') ?? 'main') ?? '');
          at;
          at = this.commits.get(at.parents[0] ?? '')
        ) {
          const before = this.commits.get(at.parents[0] ?? '')?.files ?? {};
          const path = query.get('path') ?? '';
          if (Object.keys(at.files).some((name) => name.startsWith(path) && at!.files[name]!.sha !== before[name]?.sha))
            list.push(this.#view(at));
        }
        return [200, list];
      },
    ],
    [
      'GET /repos/{owner}/{repo}/commits/{ref}/check-runs',
      /^\/commits\/([^/]+)\/check-runs$/,
      () =>
        this.fineGrained
          ? [403, { message: 'Resource not accessible by personal access token' }]
          : [200, { total_count: 1, check_runs: [{ status: 'completed', conclusion: 'success' }] }],
    ],
    [
      'GET /repos/{owner}/{repo}/commits/{ref}/status',
      /^\/commits\/([^/]+)\/status$/,
      () => [200, { state: 'pending', total_count: 0, statuses: [] }],
    ],
    [
      'GET /repos/{owner}/{repo}/commits/{ref}',
      /^\/commits\/([^/]+)$/,
      ([sha], _body, _query, { headers }) =>
        headers.accept === 'application/vnd.github.diff'
          ? [200, `diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +1 @@\n-${sha}\n+new\n`]
          : [200, this.#view(this.commits.get(sha!)!)],
    ],
    [
      'GET /repos/{owner}/{repo}/git/ref/{ref}',
      /^\/git\/ref\/heads\/(.+)$/,
      ([name]) =>
        this.refs.has(name!)
          ? [200, { ref: `refs/heads/${name}`, object: { type: 'commit', sha: this.refs.get(name!) } }]
          : [404, { message: 'Not Found' }],
    ],
    [
      'GET /repos/{owner}/{repo}/git/commits/{commit_sha}',
      /^\/git\/commits\/(.+)$/,
      ([sha]) => [200, { sha, tree: { sha: this.#tree(this.commits.get(sha!)!.files) }, parents: [] }],
    ],
    [
      'POST /repos/{owner}/{repo}/git/trees',
      /^\/git\/trees$/,
      (_parts, { base_tree, tree }) => {
        const files = { ...this.#trees.get(base_tree)! };
        for (const { path, mode, sha, content } of tree)
          if (sha === null) delete files[path];
          else files[path] = { sha: blob(content), mode, text: content };
        return [201, { sha: this.#tree(files), tree: [], truncated: false }];
      },
    ],
    [
      'POST /repos/{owner}/{repo}/git/commits',
      /^\/git\/commits$/,
      (_parts, { message, tree, parents }) => {
        const sha = this.#commit(message, this.#trees.get(tree)!, parents);
        return [201, { sha, html_url: `https://github.com/${this.repo}/commit/${sha}` }];
      },
    ],
    [
      'PATCH /repos/{owner}/{repo}/git/refs/{ref}',
      /^\/git\/refs\/heads\/(.+)$/,
      ([name], { sha }) => {
        if (this.protected)
          return [422, { message: 'Repository rule violations found\n\nChanges must be made through a pull request.' }];
        if (!this.commits.get(sha)!.parents.includes(this.refs.get(name!)!))
          return [422, { message: 'Update is not a fast forward' }];
        this.refs.set(name!, sha);
        return [200, { ref: `refs/heads/${name}`, object: { type: 'commit', sha } }];
      },
    ],
    [
      'POST /repos/{owner}/{repo}/git/refs',
      /^\/git\/refs$/,
      (_parts, { ref, sha }) => {
        this.refs.set(ref.replace('refs/heads/', ''), sha);
        return [201, { ref, object: { type: 'commit', sha } }];
      },
    ],
    [
      'DELETE /repos/{owner}/{repo}/git/refs/{ref}',
      /^\/git\/refs\/heads\/(.+)$/,
      ([name]) => (this.refs.delete(name!) ? [204] : [422, { message: 'Reference does not exist' }]),
    ],
    [
      'POST /repos/{owner}/{repo}/pulls',
      /^\/pulls$/,
      (_parts, { head, base, title }) => {
        if (this.refs.get(head) === this.refs.get(base))
          return [
            422,
            { message: 'Validation Failed', errors: [{ message: `No commits between ${base} and ${head}` }] },
          ];
        const pull: Pull = {
          number: this.pulls.length + 11,
          title,
          head,
          base,
          start: this.refs.get(base)!,
          state: 'open',
          merged: null,
          seen: 0,
        };
        this.pulls.push(pull);
        return [201, this.#shown(pull)];
      },
    ],
    [
      'GET /repos/{owner}/{repo}/pulls',
      /^\/pulls$/,
      () => [200, this.pulls.filter(({ state }) => state === 'open').map((pull) => this.#listed(pull))],
    ],
    [
      'GET /repos/{owner}/{repo}/pulls/{pull_number}',
      /^\/pulls\/(\d+)$/,
      ([id]) => [200, this.#shown(this.#pull(id!))],
    ],
    [
      'PATCH /repos/{owner}/{repo}/pulls/{pull_number}',
      /^\/pulls\/(\d+)$/,
      ([id], { state }) => {
        this.#pull(id!).state = state;
        return [200, this.#shown(this.#pull(id!))];
      },
    ],
    [
      'PUT /repos/{owner}/{repo}/pulls/{pull_number}/merge',
      /^\/pulls\/(\d+)\/merge$/,
      ([id], { sha }) => {
        const pull = this.#pull(id!);
        if (sha !== this.refs.get(pull.head))
          return [409, { message: 'Head branch was modified. Review and try the merge again.' }];
        if (this.#shown(pull).mergeable_state === 'dirty') return [405, { message: 'Pull Request is not mergeable' }];
        const start = this.commits.get(pull.start)!.files;
        const files = { ...this.files(pull.base) };
        for (const [path, file] of Object.entries(this.files(pull.head)))
          if (file.sha !== start[path]?.sha) files[path] = file;
        pull.merged = this.#commit(`${pull.title} (#${id})`, files, [this.refs.get(pull.base)!]);
        pull.state = 'closed';
        this.refs.set(pull.base, pull.merged);
        return [200, { sha: pull.merged, merged: true, message: 'Pull Request successfully merged' }];
      },
    ],
    [
      'GET /repos/{owner}/{repo}/actions/runs',
      /^\/actions\/runs$/,
      () => [200, { total_count: this.runs.length, workflow_runs: this.runs }],
    ],
    ['POST /repos/{owner}/{repo}/actions/runs/{run_id}/rerun', /^\/actions\/runs\/(\d+)\/rerun$/, () => [201, {}]],
    [
      'POST /repos/{owner}/{repo}/actions/runs/{run_id}/rerun-failed-jobs',
      /^\/actions\/runs\/(\d+)\/rerun-failed-jobs$/,
      () => [201, {}],
    ],
    ['POST /repos/{owner}/{repo}/actions/runs/{run_id}/cancel', /^\/actions\/runs\/(\d+)\/cancel$/, () => [202, {}]],
    [
      'GET /repos/{owner}/{repo}/releases',
      /^\/releases$/,
      () => [
        200,
        [
          {
            id: 5,
            name: null,
            tag_name: 'v2.0.0',
            html_url: 'https://github.com/alex/homelab/releases/tag/v2.0.0',
            published_at: new Date().toISOString(),
            draft: false,
          },
        ],
      ],
    ],
  ];
  #pull = (id: string) => this.pulls.find((pull) => pull.number === Number(id))!;
}
