import { join } from 'node:path';
import { type Asked, Forge, type ForgePull, type Route, type Said } from '../../_git/test/forge.ts';
import requests from './requests.json' with { type: 'json' };

const rules = requests.calls as unknown as Record<
  string,
  { query: string[]; body?: Record<string, string>; required?: string[] }
>;
const R = String.raw`\/repos\/([^/]+\/[^/]+)`;

export class RepoGitHub extends Forge {
  readonly problems: string[] = [];
  repos: string[] = [];
  closed: string[] = [];

  protected override repoAt() {
    return undefined;
  }
  protected override refusal(status: number, message: string): Said {
    return { status, json: { message, documentation_url: 'https://docs.github.com/rest' } };
  }
  override async create(repo: string) {
    await super.create(repo);
    this.repos.push(repo);
  }
  override async protect(_repo: string, branch: string) {
    this.closed.push(branch);
  }
  #route(name: string, path: string, answer: (asked: Asked, ...parts: string[]) => Promise<Said> | Said): Route {
    const [method = ''] = name.split(' ');
    const writes = method !== 'GET';
    return [
      method,
      new RegExp(`^${path}$`),
      (asked, ...parts) => {
        if (!asked.key) return this.refusal(401, 'Bad credentials');
        if (writes && asked.key !== 'writer')
          return this.refusal(403, 'Resource not accessible by personal access token');
        const rule = rules[name];
        if (!rule) this.problems.push(`${name} is not described`);
        for (const key of asked.query.keys())
          if (!rule?.query.includes(key)) this.problems.push(`${name} has no query ${key}`);
        const fields = Object.keys(asked.json ?? {});
        for (const key of fields) if (!rule?.body?.[key]) this.problems.push(`${name} has no field ${key}`);
        if (rule?.required?.some((key) => !fields.includes(key))) return this.refusal(422, 'Invalid request.');
        if (parts[0]?.includes('/') && !this.repos.includes(parts[0])) return this.refusal(404, 'Not Found');
        return answer(asked, ...parts);
      },
    ];
  }
  async #id(repo: string, ref: string) {
    return (await this.git(repo, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`).catch(() => '')) || undefined;
  }
  #empty = () => this.refusal(409, 'Git Repository is empty.');
  #link = (repo: string, rest: string) => `https://github.com/${repo}/${rest}`;
  async #pull(pull: ForgePull) {
    const clean = pull.state === 'open' ? Boolean(await this.merged(pull)) : null;
    const end = async (ref: string) => ({
      ref,
      sha: (await this.headOf(pull.repo, ref)) ?? pull.head,
      repo: { full_name: pull.repo },
    });
    return {
      ...{ number: pull.id, title: pull.title, html_url: this.#link(pull.repo, `pull/${pull.id}`), draft: false },
      ...{
        state: pull.state === 'open' ? 'open' : 'closed',
        merged_at: pull.state === 'merged' ? new Date().toISOString() : null,
      },
      ...{
        merge_commit_sha: pull.commit ?? null,
        mergeable: clean,
        mergeable_state: clean === false ? 'dirty' : 'clean',
      },
      ...{ created_at: new Date(pull.created).toISOString(), user: { login: 'alex' } },
      ...{ head: await end(pull.branch), base: await end(pull.into) },
    };
  }
  async #write(
    repo: string,
    base: string | undefined,
    entries: { path: string; mode: string; sha?: string | null; content?: string }[],
  ) {
    const index = join(this.folder(repo), `index-${Math.random().toString(36).slice(2)}`);
    if (base) await this.plumb(repo, ['read-tree', base], { index });
    for (const { path, mode, sha, content } of entries) {
      const id =
        sha === null
          ? '0'.repeat(40)
          : (await this.plumb(repo, ['hash-object', '-w', '--stdin'], { input: content ?? '' })).toString().trim();
      await this.plumb(repo, ['update-index', '-z', '--index-info'], {
        index,
        input: `${sha === null ? '0' : mode} ${id}\t${path}\0`,
      });
    }
    return (await this.plumb(repo, ['write-tree'], { index })).toString().trim();
  }
  async #commit(repo: string, tree: string, parents: string[], message: string) {
    const args = ['-c', 'user.name=alex', 'commit-tree', tree, ...parents.flatMap((one) => ['-p', one]), '-F', '-'];
    return (await this.plumb(repo, args, { input: message })).toString().trim();
  }

  protected override routes: Route[] = [
    this.#route('GET /user', String.raw`\/user`, () => ({ json: { login: 'alex' } })),
    this.#route('GET /repos/{owner}/{repo}', R, (_asked, repo) => ({
      json: {
        ...{
          full_name: repo,
          html_url: this.#link(repo!, '').slice(0, -1),
          default_branch: 'main',
          private: true,
          archived: false,
        },
        ...{ permissions: { admin: true, push: true, pull: true }, allow_merge_commit: true, allow_squash_merge: true },
      },
    })),
    this.#route(
      'GET /repos/{owner}/{repo}/git/trees/{tree_sha}',
      `${R}\\/git\\/trees\\/(.+)`,
      async (asked, repo, ref) => {
        if (!(await this.headOf(repo!, 'main'))) return this.#empty();
        const deep = asked.query.get('recursive') ? ['-r', '-t'] : [];
        const text = await this.plumb(repo!, ['ls-tree', '-z', '-l', ...deep, ref!]).catch(() => undefined);
        if (!text) return this.refusal(404, 'Not Found');
        const tree = text
          .toString()
          .split('\0')
          .filter(Boolean)
          .map((line) => {
            const [facts = '', path] = line.split('\t');
            const [mode, type, sha, size] = facts.split(/ +/);
            return { path, mode, type, sha, ...(type === 'blob' ? { size: Number(size) } : {}) };
          });
        return { json: { sha: ref, truncated: false, tree } };
      },
    ),
    this.#route('GET /repos/{owner}/{repo}/contents/{path}', `${R}\\/contents\\/(.+)`, async (asked, repo, path) => {
      const id = await this.#id(repo!, asked.query.get('ref') ?? 'main');
      const text = id && (await this.plumb(repo!, ['cat-file', 'blob', `${id}:${path}`]).catch(() => undefined));
      if (!text) return this.refusal(404, id ? 'Not Found' : `No commit found for the ref ${asked.query.get('ref')}`);
      const content = text.toString('base64').replace(/.{60}/g, '$&\n');
      return { json: { type: 'file', encoding: 'base64', size: text.length, path, content } };
    }),
    this.#route('PUT /repos/{owner}/{repo}/contents/{path}', `${R}\\/contents\\/(.+)`, async (asked, repo, path) => {
      const { branch, content, message } = asked.json;
      const head = await this.headOf(repo!, branch);
      const tree = await this.#write(repo!, head, [
        { path: path!, mode: '100644', content: Buffer.from(content, 'base64').toString() },
      ]);
      const sha = await this.#commit(repo!, tree, head ? [head] : [], message);
      await this.git(repo!, 'update-ref', `refs/heads/${branch}`, sha);
      return {
        status: 201,
        json: { content: { path }, commit: { sha, html_url: this.#link(repo!, `commit/${sha}`) } },
      };
    }),
    this.#route('GET /repos/{owner}/{repo}/commits', `${R}\\/commits`, async (asked, repo) => {
      const ref = asked.query.get('sha') ?? 'main';
      if (!(await this.headOf(repo!, 'main'))) return this.#empty();
      if (!(await this.#id(repo!, ref))) return this.refusal(404, 'Not Found');
      const [since, path] = [asked.query.get('since'), asked.query.get('path')];
      const args = [`-n${asked.query.get('per_page') ?? 30}`, ...(since ? [`--since=${since}`] : [])];
      const text = await this.git(
        repo!,
        'log',
        ...args,
        '--format=%H%x1f%P%x1f%cI%x1f%an%x1f%s',
        ref,
        '--',
        ...(path ? [path] : []),
      );
      const list = text
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const [sha, parents, date, name, message] = line.split('\x1f') as [string, string, string, string, string];
          return {
            ...{ sha, html_url: this.#link(repo!, `commit/${sha}`), author: { login: name, type: 'User' } },
            commit: { message, author: { name, date }, committer: { name, date } },
            parents: parents
              .split(' ')
              .filter(Boolean)
              .map((one) => ({ sha: one })),
          };
        });
      return { json: list };
    }),
    this.#route('GET /repos/{owner}/{repo}/commits/{ref}/check-runs', `${R}\\/commits\\/([^/]+)\\/check-runs`, () => ({
      json: { total_count: 0, check_runs: [] },
    })),
    this.#route('GET /repos/{owner}/{repo}/commits/{ref}/status', `${R}\\/commits\\/([^/]+)\\/status`, () => ({
      json: { state: 'pending', total_count: 0, statuses: [] },
    })),
    this.#route('GET /repos/{owner}/{repo}/commits/{ref}', `${R}\\/commits\\/([^/]+)`, async (_asked, repo, ref) => ({
      text: await this.git(repo!, 'show', '--format=', '--first-parent', '-m', ref!),
    })),
    this.#route(
      'GET /repos/{owner}/{repo}/git/ref/{ref}',
      `${R}\\/git\\/ref\\/heads\\/(.+)`,
      async (_asked, repo, name) => {
        if (!(await this.headOf(repo!, 'main'))) return this.#empty();
        const sha = await this.headOf(repo!, name!);
        return sha
          ? { json: { ref: `refs/heads/${name}`, object: { type: 'commit', sha } } }
          : this.refusal(404, 'Not Found');
      },
    ),
    this.#route(
      'GET /repos/{owner}/{repo}/git/commits/{commit_sha}',
      `${R}\\/git\\/commits\\/(.+)`,
      async (_asked, repo, sha) => ({
        json: { sha, tree: { sha: await this.git(repo!, 'rev-parse', `${sha}^{tree}`) } },
      }),
    ),
    this.#route('POST /repos/{owner}/{repo}/git/trees', `${R}\\/git\\/trees`, async ({ json }, repo) => ({
      status: 201,
      json: { sha: await this.#write(repo!, json.base_tree, json.tree), truncated: false, tree: [] },
    })),
    this.#route('POST /repos/{owner}/{repo}/git/commits', `${R}\\/git\\/commits`, async ({ json }, repo) => {
      const sha = await this.#commit(repo!, json.tree, json.parents, json.message);
      return { status: 201, json: { sha, html_url: this.#link(repo!, `commit/${sha}`) } };
    }),
    this.#route(
      'PATCH /repos/{owner}/{repo}/git/refs/{ref}',
      `${R}\\/git\\/refs\\/heads\\/(.+)`,
      async ({ json }, repo, name) => {
        if (this.closed.includes(name!))
          return this.refusal(422, 'Repository rule violations found\n\nChanges must be made through a pull request.');
        const before = (await this.headOf(repo!, name!))!;
        const forward = (await this.git(repo!, 'rev-parse', `${json.sha}^`)) === before;
        const moved =
          forward &&
          (await this.git(repo!, 'update-ref', `refs/heads/${name}`, json.sha, before).then(
            () => true,
            () => false,
          ));
        return moved
          ? { json: { ref: `refs/heads/${name}`, object: { type: 'commit', sha: json.sha } } }
          : this.refusal(422, 'Update is not a fast forward');
      },
    ),
    this.#route('POST /repos/{owner}/{repo}/git/refs', `${R}\\/git\\/refs`, async ({ json }, repo) => {
      await this.git(repo!, 'update-ref', json.ref, json.sha);
      return { status: 201, json: { ref: json.ref, object: { type: 'commit', sha: json.sha } } };
    }),
    this.#route(
      'DELETE /repos/{owner}/{repo}/git/refs/{ref}',
      `${R}\\/git\\/refs\\/heads\\/(.+)`,
      async (_asked, repo, name) => {
        await this.drop(repo!, name!);
        return { status: 204 };
      },
    ),
    this.#route('POST /repos/{owner}/{repo}/pulls', `${R}\\/pulls`, async ({ json }, repo) => {
      const made = await this.open({
        repo: repo!,
        title: json.title,
        text: json.body,
        branch: json.head,
        into: json.base,
      });
      return made ? { status: 201, json: await this.#pull(made) } : this.refusal(422, 'Validation Failed');
    }),
    this.#route('GET /repos/{owner}/{repo}/pulls/{pull_number}', `${R}\\/pulls\\/(\\d+)`, async (_asked, repo, id) => ({
      json: await this.#pull(this.pull(repo!, id!)!),
    })),
    this.#route(
      'PATCH /repos/{owner}/{repo}/pulls/{pull_number}',
      `${R}\\/pulls\\/(\\d+)`,
      async ({ json }, repo, id) => {
        const pull = this.pull(repo!, id!)!;
        if (json.state === 'closed') pull.state = 'closed';
        return { json: await this.#pull(pull) };
      },
    ),
    this.#route(
      'PUT /repos/{owner}/{repo}/pulls/{pull_number}/merge',
      `${R}\\/pulls\\/(\\d+)\\/merge`,
      async (_asked, repo, id) => {
        const pull = this.pull(repo!, id!)!;
        if (!(await this.merge(pull, false))) return this.refusal(405, 'Pull Request is not mergeable');
        return { json: { sha: pull.commit, merged: true, message: 'Pull Request successfully merged' } };
      },
    ),
  ];
}
