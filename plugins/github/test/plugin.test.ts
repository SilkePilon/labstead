import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createBuilder } from '@labstead/kit/build';
import { tryPlugin } from '@labstead/kit/try';
import type { GitCommit, GitPull, GitRepo, GitWritten } from '@labstead/sdk';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { blob, FakeGitHub } from './fake.ts';

const repo = 'alex/homelab';
const path = 'apps/memos/deployment.yaml';
const first = 'image: memos:1\nname: "ü"\n';
const second = 'image: memos:2\nname: "ü"\n';
const builder = createBuilder();
const built = await builder.build(fileURLToPath(new URL('..', import.meta.url)));
await builder.close();

let github: FakeGitHub;
let stage: Awaited<ReturnType<typeof tryPlugin>>;
const git = <T>(what: string, args: object) => stage.call(['git', ...what.split('.')], [args]) as Promise<T>;
const write = (branch: string, files: object[], from?: string) =>
  git<GitWritten>('commit', { repo, branch, from, message: 'Change files', files });
const propose = async (branch = 'labstead/memos') => {
  await write(branch, [{ path, before: first, text: second }], 'main');
  return git<{ id: string; link: string }>('pulls.propose', {
    repo,
    branch,
    into: 'main',
    title: 'Update memos',
    text: 'x',
  });
};

beforeEach(async () => {
  github = new FakeGitHub();
  const address = await github.start();
  github.push('feat: memos', { [path]: first });
  stage = await tryPlugin({ built, fields: { address, token: 'demo-key' } });
});
afterEach(async () => {
  await stage.close();
  await github.stop();
  expect(github.problems).toEqual([]);
  if (process.env.SAVE_ANSWERS)
    await writeFile(`${process.env.SAVE_ANSWERS}/${Date.now()}.json`, JSON.stringify(github.answers));
});

describe('github', () => {
  it('signs in and collects', async () => {
    github.runs = [
      {
        id: 7,
        name: 'Build',
        display_title: 'Update memos',
        head_branch: 'main',
        head_sha: 'a',
        status: 'completed',
        conclusion: 'failure',
        html_url: 'https://github.com/alex/homelab/actions/runs/7',
        created_at: '2027-01-01T01:00:00Z',
        run_started_at: '2027-01-01T01:00:00Z',
        updated_at: '2027-01-01T01:02:00Z',
      },
      {
        id: 8,
        name: 'Build',
        display_title: '',
        head_branch: 'main',
        head_sha: 'b',
        status: 'in_progress',
        conclusion: null,
        html_url: 'https://github.com/alex/homelab/actions/runs/8',
        created_at: '2027-01-01T02:00:00Z',
        updated_at: '2027-01-01T02:00:10Z',
      },
      {
        id: 9,
        name: 'Lint',
        display_title: 'x',
        head_branch: 'main',
        head_sha: 'c',
        status: 'completed',
        conclusion: 'skipped',
        html_url: 'https://github.com/alex/homelab/actions/runs/9',
        created_at: '2027-01-01T02:00:00Z',
        updated_at: '2027-01-01T02:00:10Z',
      },
    ];
    expect(await stage.test()).toMatchObject({ name: 'GitHub', about: 'alex' });
    await propose();
    for (const { collector, error, problems } of await stage.collectAll())
      expect([collector, error, problems]).toEqual([collector, undefined, []]);
    expect(stage.all('repo')).toMatchObject([{ id: repo, branch: 'main', private: true }]);
    expect(stage.all('pullRequest')).toMatchObject([
      { id: `${repo}#11`, state: 'pending', checks: 'failed', into: 'main' },
    ]);
    expect(stage.all('change').map(({ name }) => name)).toEqual(['feat: memos', 'feat: first apps']);
    expect(stage.all('event')).toMatchObject([{ name: 'homelab v2.0.0' }]);
    expect(stage.all('build')).toMatchObject([
      { name: 'Update memos', state: 'failed', took: 120_000 },
      { name: 'Build', state: 'running' },
    ]);
    await stage.act('retry', `${repo}/7`);
    await stage.act('cancel', `${repo}/8`);
    expect(github.sent.slice(-2)).toEqual([
      `POST /repos/${repo}/actions/runs/7/rerun-failed-jobs`,
      `POST /repos/${repo}/actions/runs/8/cancel`,
    ]);
  });

  it('finds only its own repos', async () => {
    const { host } = new URL((stage.start.config as { address: string }).address);
    expect(await git<GitRepo>('find', { address: `http://${host}/alex/homelab.git` })).toMatchObject({
      repo,
      branch: 'main',
      writes: true,
    });
    expect(await git('find', { address: `http://${host}/alex/other` })).toBeNull();
    expect(await git('find', { address: 'https://git.example.com/alex/homelab' })).toBeNull();
  });

  it('writes several files in one commit and keeps the mode', async () => {
    github.files()['README.md']!.mode = '100755';
    const made = await write('main', [
      { path, before: first, text: second },
      { path: 'apps/new/ü.yaml', before: null, text: 'a: 1\n' },
      { path: 'README.md', before: '# Homelab\n', text: '# Lab\n' },
    ]);
    expect(made).toHaveProperty('id', github.refs.get('main'));
    expect(github.files()[path]).toMatchObject({ text: second, sha: blob(second) });
    expect(github.files()['README.md']!.mode).toBe('100755');
    expect(await git('read', { repo, path: 'apps/new/ü.yaml' })).toBe('a: 1\n');
    expect(await git('tree', { repo, path: 'apps/new' })).toEqual([
      { path: 'apps/new/ü.yaml', size: 5, id: blob('a: 1\n') },
    ]);
    expect(await write('main', [{ path: 'apps/new/ü.yaml', before: 'a: 1\n', text: null }])).toHaveProperty('id');
    expect(github.files()['apps/new/ü.yaml']).toBeUndefined();
  });

  it('refuses a file that changed and a protected branch', async () => {
    expect(await write('main', [{ path, before: 'old', text: second }])).toEqual({ refused: 'changed' });
    expect(await write('main', [{ path, before: null, text: second }])).toEqual({ refused: 'changed' });
    expect(github.files()[path]!.text).toBe(first);
    github.protected = true;
    expect(await write('main', [{ path, before: first, text: second }])).toEqual({ refused: 'protected' });
    expect(await write('labstead/safe', [{ path, before: first, text: second }], 'main')).toHaveProperty('id');
  });

  it('proposes and merges, and removes its branch', async () => {
    const { id } = await propose();
    expect(await git<GitPull>('pulls.pull', { repo, id })).toMatchObject({
      state: 'open',
      merges: 'yes',
      into: 'main',
    });
    const { commit } = await git<{ commit: string }>('pulls.merge', { repo, id });
    expect(github.refs.get('main')).toBe(commit);
    expect(github.refs.has('labstead/memos')).toBe(false);
    expect(await git<GitPull>('pulls.pull', { repo, id })).toMatchObject({ state: 'merged', commit });
    await expect(git('pulls.propose', { repo, branch: 'main', into: 'main', title: 'x', text: '' })).rejects.toThrow(
      'No commits between',
    );
  });

  it('sees a conflict, and closes', async () => {
    const { id } = await propose();
    github.push('meanwhile', { [path]: 'image: memos:3\n' });
    expect(await git<GitPull>('pulls.pull', { repo, id })).toMatchObject({ merges: 'conflict' });
    await expect(git('pulls.merge', { repo, id })).rejects.toThrow('not mergeable');
    await git('pulls.close', { repo, id });
    expect(await git<GitPull>('pulls.pull', { repo, id })).toMatchObject({ state: 'closed' });
  });

  it('reads commits and lines', async () => {
    const list = await git<GitCommit[]>('commits', { repo, path: 'apps/memos', since: Date.now() - 60_000 });
    expect(list).toMatchObject([
      { title: 'feat: memos', author: 'Alex', automatic: false, parent: expect.any(String) },
    ]);
    expect(await git('diff', { repo, commit: list[0]!.id })).toContain('+new');
  });

  it('asks nothing twice and waits when the limit is reached', async () => {
    await stage.collectAll();
    github.limited = true;
    const before = github.sent.length;
    await expect(git('commits', { repo, path: 'nowhere' })).rejects.toThrow(/no more requests until \d\d:\d\d UTC/);
    await expect(git('commits', { repo, path: 'nowhere' })).rejects.toMatchObject({ code: 'limit' });
    await expect(git('diff', { repo, commit: 'x' })).rejects.toMatchObject({ code: 'limit' });
    expect(github.sent.length).toBe(before + 1);
    for (const { error, collector } of await stage.collectAll()) expect(error, collector).toBeUndefined();
    expect(github.sent.length).toBe(before + 1);
  });
});
