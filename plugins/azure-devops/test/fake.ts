import { type Asked, Forge, type ForgePull, type Route, type Said } from '../../_git/test/forge.ts';

const P = String.raw`\/alex\/([^/]+)\/_apis`;
const R = String.raw`${P}\/git\/repositories\/([^/]+)`;
const route = (text: string) => new RegExp(`^${text}$`);
const project = { id: '6ce954b1-ce1f-45d1-b94d-e6bf2464ba2c', name: 'Home Lab', state: 'wellFormed' };

export class FakeAzure extends Forge {
  policies: { status: string; type: string; blocking?: boolean }[] = [];
  runs: object[] = [];
  repos: string[] = [];
  #merging = new Set<number>();

  protected override repoAt(path: string) {
    const found = /^\/alex\/([^/]+)\/_git\/([^/]+)$/.exec(path);
    const repo = found && `${found[1]}/${found[2]}`;
    return this.repos.find((one) => one === repo);
  }
  protected override refusal(status: number, message: string): Said {
    return { status, json: { $id: '1', innerException: null, message, typeKey: 'GitException', errorCode: 0 } };
  }
  override async create(repo: string) {
    await super.create(repo);
    this.repos.push(repo);
  }
  #open(asked: Asked, answer: () => Promise<Said> | Said, level: 'reader' | 'writer' = 'reader'): Promise<Said> | Said {
    if (!/^6\.0(-preview)?$/.test(asked.query.get('api-version') ?? ''))
      return this.refusal(400, 'No api-version was supplied');
    if (!asked.key)
      return { status: 203, text: '<!DOCTYPE html><html><title>Azure DevOps Services | Sign In</title></html>' };
    if (level === 'writer' && asked.key !== 'writer')
      return this.refusal(403, 'TF401027: You need the Git permission to perform this action.');
    return answer();
  }
  async #repository(repo: string) {
    const name = repo.split('/')[1]!;
    const filled = await this.headOf(repo, 'main');
    const web = `${this.url}/alex/Home%20Lab/_git/${encodeURIComponent(name)}`;
    return {
      ...{
        id: `id-${name}`,
        name,
        project,
        size: 1,
        isDisabled: false,
        webUrl: web,
        remoteUrl: web.replace('://', '://alex@'),
      },
      ...(filled ? { defaultBranch: 'refs/heads/main' } : {}),
      sshUrl: `git@ssh.dev.azure.com:v3/alex/Home%20Lab/${name}`,
    };
  }
  #with(asked: Asked, [space, name]: string[], answer: (repo: string) => Promise<Said> | Said, level?: 'writer') {
    return this.#open(
      asked,
      () => {
        const repo = this.repos.find(
          (one) => one === `${space}/${name}` || (space === project.name && `id-${one.split('/')[1]}` === name),
        );
        return repo
          ? answer(repo)
          : this.refusal(404, `TF401019: The Git repository with name or identifier ${name} does not exist.`);
      },
      level,
    );
  }
  async #pull(pull: ForgePull) {
    const clean = Boolean(pull.state !== 'open' || (await this.merged(pull)));
    return {
      ...{ pullRequestId: pull.id, codeReviewId: pull.id, title: pull.title, isDraft: false },
      status: { open: 'active', merged: 'completed', closed: 'abandoned' }[pull.state],
      ...{ creationDate: new Date(pull.created).toISOString(), createdBy: { displayName: 'Alex' } },
      ...{ sourceRefName: `refs/heads/${pull.branch}`, targetRefName: `refs/heads/${pull.into}` },
      ...{ mergeStatus: clean ? 'succeeded' : 'conflicts', lastMergeSourceCommit: { commitId: pull.head } },
      ...(pull.commit ? { lastMergeCommit: { commitId: pull.commit } } : {}),
      repository: await this.#repository(pull.repo),
    };
  }
  #one(asked: Asked, [space, name, id]: string[], answer: (pull: ForgePull) => Promise<Said> | Said, level?: 'writer') {
    return this.#with(
      asked,
      [space!, name!],
      (repo) => {
        const pull = this.pull(repo, id!);
        return pull ? answer(pull) : this.refusal(404, `TF401180: The requested pull request was not found.`);
      },
      level,
    );
  }

  protected override routes: Route[] = [
    [
      'GET',
      /^\/alex\/_apis\/connectionData$/,
      (asked) =>
        this.#open(asked, () => ({
          json: {
            authenticatedUser: {
              ...{ id: 'u1', providerDisplayName: 'Alex Jansen' },
              properties: { Account: { $type: 'System.String', $value: 'alex@example.com' } },
            },
          },
        })),
    ],
    [
      'GET',
      /^\/alex\/_apis\/projects$/,
      (asked) => this.#open(asked, () => ({ json: { count: 1, value: [project] } })),
    ],
    [
      'GET',
      route(`${P}\\/git\\/repositories`),
      (asked) =>
        this.#open(asked, async () => ({
          json: { value: await Promise.all(this.repos.map((one) => this.#repository(one))) },
        })),
    ],
    [
      'GET',
      route(R),
      (asked, ...at) => this.#with(asked, at, async (repo) => ({ json: await this.#repository(repo) })),
    ],
    [
      'GET',
      route(`${R}\\/commits`),
      (asked, ...at) =>
        this.#with(asked, at, async (repo) => {
          const ref = asked.query.get('searchCriteria.itemVersion.version')!;
          const list = await this.log(repo, ref, Number(asked.query.get('searchCriteria.$top')));
          const value = list.map(({ id, time, name, email, title }) => {
            const who = { name, email, date: new Date(time).toISOString() };
            return { commitId: id, comment: title, author: who, committer: who };
          });
          return { json: { count: value.length, value } };
        }),
    ],
    [
      'GET',
      route(`${P}\\/git\\/pullrequests`),
      (asked) =>
        this.#open(asked, async () => {
          const active = this.pulls.filter(({ state }) => state === 'open');
          return { json: { value: await Promise.all(active.map((one) => this.#pull(one))) } };
        }),
    ],
    [
      'POST',
      route(`${R}\\/pullrequests`),
      (asked, ...at) =>
        this.#with(
          asked,
          at,
          async (repo) => {
            const { sourceRefName, targetRefName, title, description } = asked.json;
            const [branch, into] = [sourceRefName, targetRefName].map((ref: string) =>
              ref.replace('refs/heads/', ''),
            ) as [string, string];
            const made = await this.open({ repo, title, text: description, branch, into });
            return made
              ? { status: 201, json: await this.#pull(made) }
              : this.refusal(400, 'TF401398: The source branch does not exist.');
          },
          'writer',
        ),
    ],
    [
      'GET',
      route(`${R}\\/pullrequests\\/(\\d+)`),
      (asked, ...at) =>
        this.#one(asked, at, async (pull) => {
          if (this.#merging.delete(pull.id)) await this.merge(pull, true);
          return { json: await this.#pull(pull) };
        }),
    ],
    [
      'PATCH',
      route(`${R}\\/pullrequests\\/(\\d+)`),
      (asked, ...at) =>
        this.#one(
          asked,
          at,
          async (pull) => {
            const { status, lastMergeSourceCommit } = asked.json;
            if (status === 'abandoned') pull.state = 'closed';
            if (status === 'completed') {
              if (lastMergeSourceCommit?.commitId !== pull.head)
                return this.refusal(409, 'TF401192: The pull request was updated.');
              this.#merging.add(pull.id);
            }
            return { json: await this.#pull(pull) };
          },
          'writer',
        ),
    ],
    [
      'POST',
      route(`${R}\\/refs`),
      (asked, ...at) =>
        this.#with(
          asked,
          at,
          async (repo) => {
            const [{ name, oldObjectId, newObjectId }] = asked.json;
            const branch = name.replace('refs/heads/', '');
            const success = (await this.headOf(repo, branch)) === oldObjectId && /^0{40}$/.test(newObjectId);
            if (success) await this.drop(repo, branch);
            return { json: { value: [{ name, oldObjectId, newObjectId, success }] } };
          },
          'writer',
        ),
    ],
    [
      'GET',
      route(`${P}\\/policy\\/evaluations`),
      (asked) =>
        this.#open(asked, () => {
          if (!asked.query.get('artifactId')?.startsWith(`vstfs:///CodeReview/CodeReviewId/${project.id}/`))
            return this.refusal(400, 'The artifact id is not valid');
          const value = this.policies.map(({ status, type, blocking = true }) => ({
            status,
            configuration: { isBlocking: blocking, isEnabled: true, type: { displayName: type } },
          }));
          return { json: { value } };
        }),
    ],
    ['GET', route(`${P}\\/build\\/builds`), (asked) => this.#open(asked, () => ({ json: { value: this.runs } }))],
    [
      'PATCH',
      route(`${P}\\/build\\/builds\\/(\\d+)`),
      (asked) => this.#open(asked, () => ({ json: this.runs[0] ?? {} }), 'writer'),
    ],
  ];
}
