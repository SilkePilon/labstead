import { type Asked, Forge, type ForgePull, type Route, type Said } from '../../_git/test/forge.ts';

const B = String.raw`\/rest\/api\/latest`;
const R = String.raw`${B}\/projects\/([^/]+\/repos\/[^/]+)`;
const route = (text: string) => new RegExp(`^${text}$`);

export class FakeDataCenter extends Forge {
  builds = { successful: 0, failed: 0, inProgress: 0, cancelled: 0, unknown: 0 };
  userToken = true;
  repos: string[] = [];

  protected override repoAt(path: string) {
    const found = /^\/scm\/([^/]+\/[^/]+?)(?:\.git)?$/.exec(path)?.[1]?.toLowerCase();
    return this.repos.find((repo) => repo.toLowerCase() === found);
  }
  protected override refusal(status: number, message: string, more: object = {}): Said {
    return { status, json: { errors: [{ context: null, message, exceptionName: null, ...more }] } };
  }
  override async create(repo: string) {
    await super.create(repo);
    this.repos.push(repo);
  }
  #open(asked: Asked, answer: () => Promise<Said> | Said, level: 'reader' | 'writer' = 'reader') {
    if (!asked.login.startsWith('Bearer ') || !asked.key)
      return this.refusal(401, 'Authentication failed. Please check your credentials and try again.');
    if (level === 'writer' && asked.key !== 'writer')
      return this.refusal(401, 'You are not permitted to access this resource');
    return answer();
  }
  #with(asked: Asked, path: string, answer: (repo: string) => Promise<Said> | Said, level?: 'writer') {
    return this.#open(
      asked,
      () => {
        const repo = this.repos.find((one) => one.toLowerCase() === path.replace('/repos/', '/').toLowerCase());
        return repo ? answer(repo) : this.refusal(404, `Repository ${path} does not exist.`);
      },
      level,
    );
  }
  #repository(repo: string) {
    const [key, slug] = repo.split('/') as [string, string];
    return {
      ...{ slug, id: this.repos.indexOf(repo) + 1, name: slug, state: 'AVAILABLE', public: false, archived: false },
      project: { key, id: 1, name: key, type: 'NORMAL' },
      links: {
        clone: [
          { href: `${this.url}/scm/${repo.toLowerCase()}.git`, name: 'http' },
          { href: `ssh://git@127.0.0.1:7999/${repo.toLowerCase()}.git`, name: 'ssh' },
        ],
        self: [{ href: `${this.url}/projects/${key}/repos/${slug}/browse` }],
      },
    };
  }
  #pull({ id, version, title, state, branch, into, head, created, commit, repo }: ForgePull) {
    const end = (name: string, latestCommit = '') => ({
      ...{ id: `refs/heads/${name}`, displayId: name, latestCommit },
      repository: this.#repository(repo),
    });
    const [key, slug] = repo.split('/');
    return {
      ...{
        id,
        version,
        title,
        state: { open: 'OPEN', merged: 'MERGED', closed: 'DECLINED' }[state],
        open: state === 'open',
      },
      ...{ closed: state !== 'open', createdDate: created, fromRef: end(branch, head), toRef: end(into) },
      author: { user: { name: 'alex', displayName: 'Alex', slug: 'alex' }, role: 'AUTHOR', approved: false },
      ...(commit ? { properties: { mergeCommit: { id: commit, displayId: commit.slice(0, 11) } } } : {}),
      links: { self: [{ href: `${this.url}/projects/${key}/repos/${slug}/pull-requests/${id}` }] },
    };
  }
  #one(asked: Asked, path: string, id: string, answer: (pull: ForgePull) => Promise<Said> | Said, level?: 'writer') {
    return this.#with(
      asked,
      path,
      (repo) => {
        const pull = this.pull(repo, id);
        if (!pull) return this.refusal(404, 'No pull request exists with this ID.');
        const version = asked.query.get('version');
        if (version !== null && Number(version) !== pull.version)
          return this.refusal(409, 'You are attempting to modify a pull request based on out-of-date information.');
        return answer(pull);
      },
      level,
    );
  }

  protected override routes: Route[] = [
    [
      'GET',
      route(`${B}\\/application-properties`),
      (asked) => ({
        json: { version: '9.4.2', buildNumber: '9004002', buildDate: '1', displayName: 'Bitbucket' },
        ...(asked.key && this.userToken ? { headers: { 'x-ausername': 'alex' } } : {}),
      }),
    ],
    [
      'GET',
      route(`${B}\\/users\\/alex`),
      (asked) =>
        this.#open(asked, () => ({
          json: { name: 'alex', slug: 'alex', displayName: 'Alex Jansen', emailAddress: 'alex@example.com' },
        })),
    ],
    [
      'GET',
      route(`${B}\\/repos`),
      (asked) =>
        this.#open(asked, () => {
          const values = this.repos.map((repo) => this.#repository(repo));
          return { json: { size: values.length, limit: 25, start: 0, isLastPage: true, values } };
        }),
    ],
    ['GET', route(R), (asked, path) => this.#with(asked, path!, (repo) => ({ json: this.#repository(repo) }))],
    [
      'GET',
      route(`${R}\\/commits`),
      (asked, path) =>
        this.#with(asked, path!, async (repo) => {
          const list = await this.log(repo, asked.query.get('until') ?? 'main', Number(asked.query.get('limit')));
          if (!list.length) return this.refusal(404, 'The repository is empty.');
          const values = list.map(({ id, time, name, email, title, parents }) => ({
            ...{ id, displayId: id.slice(0, 11), author: { name, emailAddress: email }, authorTimestamp: time },
            ...{ committerTimestamp: time, message: title, parents: parents.map((one) => ({ id: one })) },
          }));
          return { json: { values, size: values.length, isLastPage: true, start: 0, limit: 30 } };
        }),
    ],
    [
      'GET',
      route(`${R}\\/pull-requests`),
      (asked, path) =>
        this.#with(asked, path!, (repo) => {
          const values = this.pulls
            .filter((one) => one.repo === repo && one.state === 'open')
            .map((one) => this.#pull(one));
          return { json: { values, size: values.length, isLastPage: true, start: 0, limit: 25 } };
        }),
    ],
    [
      'POST',
      route(`${R}\\/pull-requests`),
      (asked, path) =>
        this.#with(asked, path!, async (repo) => {
          const { title, description, fromRef, toRef } = asked.json;
          const names = [fromRef.id, toRef.id].map((id: string) => id.replace('refs/heads/', '')) as [string, string];
          const made = await this.open({ repo, title, text: description, branch: names[0], into: names[1] });
          return made
            ? { status: 201, json: this.#pull(made) }
            : this.refusal(404, `Ref "${fromRef.id}" does not exist`);
        }),
    ],
    [
      'GET',
      route(`${R}\\/pull-requests\\/(\\d+)`),
      (asked, path, id) => this.#one(asked, path!, id!, (pull) => ({ json: this.#pull(pull) })),
    ],
    [
      'GET',
      route(`${R}\\/pull-requests\\/(\\d+)\\/merge`),
      (asked, path, id) =>
        this.#one(asked, path!, id!, async (pull) => {
          const clean = Boolean(await this.merged(pull));
          const vetoes = pull.blocked ? [{ summaryMessage: pull.blocked, detailedMessage: pull.blocked }] : [];
          return { json: { conflicted: !clean, outcome: clean ? 'CLEAN' : 'CONFLICTED', vetoes } };
        }),
    ],
    [
      'POST',
      route(`${R}\\/pull-requests\\/(\\d+)\\/merge`),
      (asked, path, id) =>
        this.#one(
          asked,
          path!,
          id!,
          async (pull) => {
            if (!this.userToken)
              return this.refusal(401, 'A repository access token cannot be used to merge pull requests.');
            if (await this.merge(pull, false)) return { json: this.#pull(pull) };
            return this.refusal(409, 'The pull request has conflicts.', { conflicted: true, vetoes: [] });
          },
          'writer',
        ),
    ],
    [
      'POST',
      route(`${R}\\/pull-requests\\/(\\d+)\\/decline`),
      (asked, path, id) =>
        this.#one(asked, path!, id!, (pull) => {
          pull.state = 'closed';
          pull.version++;
          return { json: this.#pull(pull) };
        }),
    ],
    [
      'DELETE',
      route(String.raw`\/rest\/branch-utils\/latest\/projects\/([^/]+\/repos\/[^/]+)\/branches`),
      (asked, path) =>
        this.#with(
          asked,
          path!,
          async (repo) => {
            await this.drop(repo, asked.json.name.replace('refs/heads/', ''));
            return { status: 204 };
          },
          'writer',
        ),
    ],
    [
      'GET',
      route(String.raw`\/rest\/build-status\/latest\/commits\/stats\/([0-9a-f]{40})`),
      (asked) => this.#open(asked, () => ({ json: this.builds })),
    ],
  ];
}
