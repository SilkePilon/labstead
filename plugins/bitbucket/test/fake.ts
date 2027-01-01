import { type Asked, Forge, type ForgePull, type Route, type Said } from '../../_git/test/forge.ts';

const date = (time: number) => new Date(time).toISOString().replace('Z', '+00:00');
const open = (asked: Asked, answer: () => Promise<Said> | Said): Promise<Said> | Said =>
  asked.key
    ? answer()
    : {
        status: 401,
        json: { type: 'error', error: { message: 'Token is invalid, expired, or not supported for this endpoint.' } },
      };

export class FakeBitbucket extends Forge {
  statuses: string[] = [];
  pipelines: object[] = [];
  repos: string[] = [];

  protected override repoAt(path: string) {
    return /^\/([^/]+\/[^/]+)\.git$/.exec(path)?.[1];
  }
  protected override refusal(status: number, message: string): Said {
    return { status, json: { type: 'error', error: { message } } };
  }
  override async create(repo: string) {
    await super.create(repo);
    this.repos.push(repo);
  }
  #writes(asked: Asked, answer: () => Promise<Said> | Said) {
    return open(asked, () => {
      if (asked.key === 'writer') return answer();
      const detail = { granted: ['read:repository:bitbucket'], required_scopes: ['write:pullrequest:bitbucket'] };
      return {
        status: 403,
        json: {
          type: 'error',
          error: { message: 'Your credentials lack one or more required privilege scopes.', detail },
        },
      };
    });
  }
  async #repository(repo: string) {
    const [last] = await this.log(repo, 'main', 1);
    return {
      ...{ type: 'repository', full_name: repo, name: repo.split('/')[1], is_private: true, scm: 'git' },
      ...{ updated_on: date(last?.time ?? Date.now()), mainbranch: last ? { type: 'branch', name: 'main' } : null },
      links: {
        html: { href: `https://bitbucket.org/${repo}` },
        clone: [
          { name: 'https', href: `${this.url.replace('://', '://alex@')}/${repo}.git` },
          { name: 'ssh', href: `git@bitbucket.org:${repo}.git` },
        ],
      },
    };
  }
  #end(repo: string, name: string, hash?: string) {
    return {
      repository: { type: 'repository', full_name: repo },
      branch: { name, merge_strategies: ['merge_commit', 'squash'], default_merge_strategy: 'merge_commit' },
      commit: { type: 'commit', hash: hash?.slice(0, 12) },
    };
  }
  #pull({ id, repo, title, state, branch, into, head, created, commit }: ForgePull) {
    return {
      ...{ type: 'pullrequest', id, title, draft: false, created_on: date(created) },
      state: { open: 'OPEN', merged: 'MERGED', closed: 'DECLINED' }[state],
      author: { type: 'user', display_name: 'Alex' },
      ...{ source: this.#end(repo, branch, head), destination: this.#end(repo, into) },
      merge_commit: commit ? { hash: commit.slice(0, 12) } : null,
      links: { html: { href: `https://bitbucket.org/${repo}/pull-requests/${id}` } },
    };
  }
  #one(repo: string, id: string, answer: (pull: ForgePull) => Promise<Said> | Said) {
    const found = this.pull(repo, id);
    return found ? answer(found) : this.refusal(404, 'Not found');
  }

  protected override routes: Route[] = [
    [
      'GET',
      /^\/2\.0\/user\/workspaces$/,
      (asked) =>
        open(asked, () => ({
          json: {
            values: [
              { type: 'workspace_access', administrator: false, workspace: { type: 'workspace_base', slug: 'alex' } },
            ],
          },
        })),
    ],
    [
      'GET',
      /^\/2\.0\/repositories\/([^/]+)$/,
      (asked) =>
        open(asked, async () => ({
          json: { values: await Promise.all(this.repos.map((repo) => this.#repository(repo))) },
        })),
    ],
    [
      'GET',
      /^\/2\.0\/repositories\/([^/]+\/[^/]+)$/,
      (asked, repo) =>
        open(asked, async () =>
          this.repos.includes(repo!)
            ? { json: await this.#repository(repo!) }
            : this.refusal(404, `You may not have access to this repository or it no longer exists in this workspace.`),
        ),
    ],
    [
      'GET',
      /^\/2\.0\/repositories\/([^/]+\/[^/]+)\/commits\/([^/]+)$/,
      (asked, repo, ref) =>
        open(asked, async () => ({
          json: {
            values: (await this.log(repo!, ref!, Number(asked.query.get('pagelen')))).map(
              ({ id, time, name, email, title }) => ({
                ...{ type: 'commit', hash: id, date: date(time), message: `${title}\n` },
                author: { type: 'author', raw: `${name} <${email}>` },
                links: { html: { href: `https://bitbucket.org/${repo}/commits/${id}` } },
              }),
            ),
          },
        })),
    ],
    [
      'GET',
      /^\/2\.0\/repositories\/([^/]+\/[^/]+)\/commit\/([^/]+)$/,
      (asked, repo, id) =>
        open(asked, async () => ({ json: { type: 'commit', hash: await this.git(repo!, 'rev-parse', id!) } })),
    ],
    [
      'GET',
      /^\/2\.0\/repositories\/([^/]+\/[^/]+)\/pullrequests$/,
      (asked, repo) =>
        open(asked, () => ({
          json: {
            values: this.pulls.filter((one) => one.repo === repo && one.state === 'open').map((one) => this.#pull(one)),
          },
        })),
    ],
    [
      'POST',
      /^\/2\.0\/repositories\/([^/]+\/[^/]+)\/pullrequests$/,
      (asked, repo) =>
        this.#writes(asked, async () => {
          const { title, description, source, destination } = asked.json;
          const made = await this.open({
            ...{ repo: repo!, title, text: description },
            ...{ branch: source.branch.name, into: destination.branch.name },
          });
          return made ? { status: 201, json: this.#pull(made) } : this.refusal(400, 'source: branch not found');
        }),
    ],
    [
      'GET',
      /^\/2\.0\/repositories\/([^/]+\/[^/]+)\/pullrequests\/(\d+)$/,
      (asked, repo, id) => open(asked, () => this.#one(repo!, id!, (pull) => ({ json: this.#pull(pull) }))),
    ],
    [
      'GET',
      /^\/2\.0\/repositories\/([^/]+\/[^/]+)\/pullrequests\/(\d+)\/statuses$/,
      (asked) =>
        open(asked, () => ({ json: { values: this.statuses.map((state) => ({ type: 'build', key: 'ci', state })) } })),
    ],
    [
      'GET',
      /^\/2\.0\/repositories\/([^/]+\/[^/]+)\/pullrequests\/(\d+)\/mergeability\/checks$/,
      (asked, repo, id) =>
        open(asked, () =>
          this.#one(repo!, id!, async (pull) => {
            const clean = Boolean(await this.merged(pull));
            const values = [
              { type: 'pullrequest_state_check', status: 'PASSED', required: true, blocking: false },
              {
                ...{ type: 'git_mergeability_check', status: clean ? 'PASSED' : 'FAILED', required: true },
                ...{ blocking: !clean, reason: clean ? 'clean' : 'conflicts' },
              },
              ...(pull.blocked
                ? [{ type: 'standard_merge_check', status: 'FAILED', required: true, blocking: true }]
                : []),
            ];
            return { json: { size: values.length, values } };
          }),
        ),
    ],
    [
      'POST',
      /^\/2\.0\/repositories\/([^/]+\/[^/]+)\/pullrequests\/(\d+)\/merge$/,
      (asked, repo, id) =>
        this.#writes(asked, () =>
          this.#one(repo!, id!, async (pull) =>
            (await this.merge(pull, asked.json.close_source_branch))
              ? { json: this.#pull(pull) }
              : this.refusal(400, 'You can\u2019t merge until you resolve all merge conflicts.'),
          ),
        ),
    ],
    [
      'POST',
      /^\/2\.0\/repositories\/([^/]+\/[^/]+)\/pullrequests\/(\d+)\/decline$/,
      (asked, repo, id) =>
        this.#writes(asked, () =>
          this.#one(repo!, id!, (pull) => {
            pull.state = 'closed';
            return { json: this.#pull(pull) };
          }),
        ),
    ],
    [
      'DELETE',
      /^\/2\.0\/repositories\/([^/]+\/[^/]+)\/refs\/branches\/([^/]+)$/,
      (asked, repo, branch) =>
        this.#writes(asked, async () => {
          await this.drop(repo!, branch!);
          return { status: 204 };
        }),
    ],
    [
      'GET',
      /^\/2\.0\/repositories\/([^/]+\/[^/]+)\/pipelines$/,
      (asked) => open(asked, () => ({ json: { values: this.pipelines } })),
    ],
    [
      'GET',
      /^\/2\.0\/repositories\/([^/]+\/[^/]+)\/pipelines\/([^/]+)$/,
      (asked) => open(asked, () => ({ json: this.pipelines[0] })),
    ],
    [
      'POST',
      /^\/2\.0\/repositories\/([^/]+\/[^/]+)\/pipelines$/,
      (asked) => this.#writes(asked, () => ({ status: 201, json: this.pipelines[0] })),
    ],
    [
      'POST',
      /^\/2\.0\/repositories\/([^/]+\/[^/]+)\/pipelines\/([^/]+)\/stopPipeline$/,
      (asked) => this.#writes(asked, () => ({ status: 204 })),
    ],
  ];
}
