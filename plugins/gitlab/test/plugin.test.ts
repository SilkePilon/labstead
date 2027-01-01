import { createHash } from 'node:crypto';
import { type Answers, openPlugin, reply, type Sent } from '@labstead/kit/test';
import type { GitPull, GitWritten } from '@labstead/sdk';
import { describe, expect, it } from 'vitest';

const now = new Date().toISOString();
const project = {
  id: 7,
  path_with_namespace: 'alex/lab/homelab',
  web_url: 'https://git.example.com/alex/lab/homelab',
  http_url_to_repo: 'https://git.example.com/alex/lab/homelab.git',
  ssh_url_to_repo: 'git@git.example.com:alex/lab/homelab.git',
  default_branch: 'main',
  visibility: 'private',
  archived: false,
  empty_repo: false,
  last_activity_at: now,
  open_issues_count: 2,
  jobs_enabled: true,
  permissions: { project_access: { access_level: 40 }, group_access: null },
};
const request = {
  iid: 4,
  project_id: 7,
  title: 'Update memos',
  state: 'opened',
  created_at: '2027-01-01T01:00:00Z',
  source_branch: 'labstead/memos',
  target_branch: 'main',
  source_project_id: 7,
  author: { username: 'alex' },
  detailed_merge_status: 'mergeable',
  has_conflicts: false,
  merge_commit_sha: null,
  squash_commit_sha: null,
  sha: 'f00',
  web_url: 'https://git.example.com/alex/lab/homelab/-/merge_requests/4',
  head_pipeline: { status: 'success' },
};
const pipeline = (id: number, status: string) => ({
  id,
  status,
  name: null,
  sha: 'f00',
  ref: 'main',
  source: 'push',
  created_at: '2027-01-01T01:00:00Z',
  updated_at: '2027-01-01T01:03:00Z',
  web_url: `https://git.example.com/alex/lab/homelab/-/pipelines/${id}`,
});
const at = '/api/v4/projects/alex%2Flab%2Fhomelab';
const repo = project.path_with_namespace;
const blob = (text: string) =>
  createHash('sha1')
    .update(`blob ${Buffer.byteLength(text)}\0${text}`)
    .digest('hex');
const open = (answers: Answers = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { address: 'https://git.example.com', token: 'key' },
    answers: {
      'GET /api/v4/version': { version: '19.6.2-ee', revision: 'x' },
      'GET /api/v4/personal_access_tokens/self': { scopes: ['read_api'], expires_at: '2027-01-05', active: true },
      'GET /api/v4/projects': [project],
      [`GET ${at}`]: project,
      'GET /api/v4/merge_requests': [request],
      [`GET ${at}/merge_requests/4`]: request,
      'GET /api/v4/projects/7/repository/commits': [
        {
          id: 'c1',
          title: 'chore: update memos',
          author_name: 'renovate[bot]',
          committed_date: now,
          parent_ids: ['c0'],
          web_url: 'https://git.example.com/alex/lab/homelab/-/commit/c1',
        },
      ],
      [`GET ${at}/pipelines`]: [
        pipeline(9, 'failed'),
        pipeline(8, 'success'),
        pipeline(7, 'skipped'),
        pipeline(6, 'pending'),
      ],
      [`GET ${at}/releases`]: [{ name: 'Two', tag_name: 'v2', released_at: now, upcoming_release: false }],
      [`GET ${at}/repository/branches/main`]: { can_push: true, commit: { id: 'c1' } },
      [`GET ${at}/repository/files/a%2Fapp.yaml`]: { blob_id: blob('old ü\n'), last_commit_id: 'c9', size: 7 },
      [`GET ${at}/repository/files/new.yaml`]: reply(404, { message: '404 File Not Found' }),
      ...answers,
    },
  });

describe('gitlab', () => {
  it('tells when the token only reads or ends soon', async () => {
    await using plugin = await open();
    expect(await plugin.test()).toMatchObject({ version: '19.6.2', cannot: expect.arrayContaining(['merge']) });
  });

  it('collects', async () => {
    await using plugin = await open({ [`POST ${at}/pipelines/9/retry`]: {} });
    const { repo: repos, pullRequest, change, build, event } = await plugin.collect();
    expect(repos).toMatchObject([{ id: repo, private: true, issues: 2 }]);
    expect(pullRequest).toMatchObject([{ id: `${repo}!4`, checks: 'passed', into: 'main', author: 'alex' }]);
    expect(change).toMatchObject([{ id: `${repo}@c1`, automatic: true, commit: 'c1' }]);
    expect(build!.map(({ state, took }) => [state, took])).toEqual([
      ['failed', 180_000],
      ['succeeded', 180_000],
      ['scheduled', undefined],
    ]);
    expect(event).toMatchObject([{ name: 'homelab v2' }]);
    await plugin.act('retry', `${repo}/9`);
    expect(plugin.changes).toHaveLength(1);
  });

  it('finds repos in groups by every address', async () => {
    await using plugin = await open({
      'GET /api/v4/personal_access_tokens/self': { scopes: ['api'], expires_at: null, active: true },
      'GET /api/v4/projects/alex%2Fother': reply(404, { message: '404 Project Not Found' }),
    });
    const find = (address: string) => plugin.call('git.find', { address });
    expect(await find('git@git.example.com:alex/lab/homelab.git')).toMatchObject({ repo, writes: true, sure: true });
    expect(await find('https://git.example.com/alex/other')).toBeNull();
    expect(await find('https://github.com/alex/lab')).toBeNull();
  });

  it('writes with the last commit of every file', async () => {
    let sent: Sent | undefined;
    await using plugin = await open({
      [`POST ${at}/repository/commits`]: (request: Sent) => {
        sent = request;
        return { id: 'c2', web_url: 'https://git.example.com/c2' };
      },
    });
    const files = [
      { path: 'a/app.yaml', before: 'old ü\n', text: 'new\n' },
      { path: 'new.yaml', before: null, text: 'x: 1\n' },
    ];
    const made = await plugin.call('git.commit', {
      repo,
      branch: 'labstead/x',
      from: 'main',
      message: 'Update',
      files,
    });
    expect(made).toEqual({ id: 'c2', link: 'https://git.example.com/c2' });
    expect(sent!.body).toEqual({
      branch: 'labstead/x',
      start_branch: 'main',
      commit_message: 'Update',
      actions: [
        { action: 'update', file_path: 'a/app.yaml', content: 'new\n', last_commit_id: 'c9' },
        { action: 'create', file_path: 'new.yaml', content: 'x: 1\n' },
      ],
    });
  });

  it('refuses changed files and protected branches', async () => {
    const write = (plugin: Awaited<ReturnType<typeof open>>, before: string | null): Promise<GitWritten> =>
      plugin.call('git.commit', {
        repo,
        branch: 'main',
        message: 'x',
        files: [{ path: 'a/app.yaml', before, text: 'new\n' }],
      });
    await using plugin = await open();
    expect(await write(plugin, 'other\n')).toEqual({ refused: 'changed' });
    expect(await write(plugin, null)).toEqual({ refused: 'changed' });
    await using late = await open({
      [`POST ${at}/repository/commits`]: reply(400, {
        message: 'You are attempting to update a file that has changed since you started editing it.',
      }),
    });
    expect(await write(late, 'old ü\n')).toEqual({ refused: 'changed' });
    await using closed = await open({
      [`GET ${at}/repository/branches/main`]: { can_push: false, commit: { id: 'c1' } },
    });
    expect(await write(closed, 'old ü\n')).toEqual({ refused: 'protected' });
    await using small = await open({
      [`POST ${at}/repository/commits`]: reply(403, { error: 'insufficient_scope', error_description: 'x' }),
    });
    await expect(write(small, 'old ü\n')).rejects.toThrow('The token needs the scope api');
  });

  it('tells why a merge waits', async () => {
    const pull = async (change: object): Promise<GitPull> => {
      await using plugin = await open({ [`GET ${at}/merge_requests/4`]: { ...request, ...change } });
      return await plugin.call('git.pulls.pull', { repo, id: '4' });
    };
    expect(await pull({})).toMatchObject({ state: 'open', merges: 'yes', checks: 'passed' });
    expect(await pull({ detailed_merge_status: 'conflict' })).toMatchObject({ merges: 'conflict' });
    expect(await pull({ detailed_merge_status: 'not_approved' })).toMatchObject({
      merges: 'blocked',
      why: 'An approval is required',
    });
    expect(await pull({ state: 'merged', squash_commit_sha: 's1' })).toMatchObject({ state: 'merged', commit: 's1' });
  });

  it('makes one diff of all files', async () => {
    await using plugin = await open({
      [`GET ${at}/repository/commits/c1/diff`]: [
        { diff: '@@ -1 +1 @@\n-a\n+b\n', old_path: 'a', new_path: 'a', new_file: false, deleted_file: false },
        { diff: '@@ -0,0 +1 @@\n+b\n', old_path: 'n', new_path: 'n', new_file: true, deleted_file: false },
      ],
    });
    const text = await plugin.call('git.diff', { repo, commit: 'c1' });
    expect(text).toContain('--- a/a\n+++ b/a\n@@ -1 +1 @@');
    expect(text).toContain('--- /dev/null\n+++ b/n\n');
  });
});
