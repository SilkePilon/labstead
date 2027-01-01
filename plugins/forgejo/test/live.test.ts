import type { GitCommit, GitFile, GitPull, GitRepo, GitWritten } from '@labstead/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, gitServer, openLive } from './lab.ts';

const server = await gitServer();
const name = `git-test-${Date.now().toString(36)}`;
const first = 'services:\n  web:\n    image: nginx:1.29.0 # keep\n';
const second = first.replace('1.29.0', '1.29.1');

describe.skipIf(!server)('forgejo in the mock homelab', () => {
  const repo = `${server?.username}/${name}`;
  let stage: Awaited<ReturnType<typeof openLive>>;
  const git = <T>(what: string, args: object) => stage.call(['git', ...what.split('.')], [args]) as Promise<T>;
  const write = (branch: string, files: object[], from?: string) =>
    git<GitWritten>('commit', { repo, branch, from, message: 'Change files', files });
  const textOf = (path: string, ref?: string) => git<string>('read', { repo, path, ref });

  beforeAll(async () => {
    await api(server!, 'POST', '/user/repos', { name, default_branch: 'main', auto_init: true });
    stage = await openLive({ address: server!.url, token: server!.token });
  }, 60_000);
  afterAll(async () => {
    await stage?.close();
    await api(server!, 'DELETE', `/repos/${repo}`);
  });

  it('tells what it is connected to', async () => {
    expect(await stage.test()).toMatchObject({ name: 'Forgejo', version: expect.stringMatching(/^\d+\./) });
  });

  it('finds a repo by every form of its address', async () => {
    const host = new URL(server!.networkUrl).host;
    for (const address of [
      `${server!.networkUrl}/${repo}.git`,
      `${server!.url}/${repo}`,
      `ssh://git@${host}/${repo}.git`,
      `git@forgejo-ssh.git.svc.cluster.local:${repo}.git`,
    ])
      expect(await git<GitRepo>('find', { address })).toMatchObject({ repo, branch: 'main', writes: true });
    expect(await git('find', { address: `${server!.url}/${repo}-other` })).toBeNull();
  });

  it('writes several files in one commit', async () => {
    const made = await write('main', [
      { path: 'apps/web/compose.yaml', before: null, text: first },
      { path: 'apps/umläut ü.yaml', before: null, text: 'name: "ü€"\n' },
    ]);
    expect(made).toMatchObject({ id: expect.stringMatching(/^[0-9a-f]{40}$/), link: expect.stringContaining(repo) });
    expect(await textOf('apps/web/compose.yaml')).toBe(first);
    expect(await textOf('apps/umläut ü.yaml')).toBe('name: "ü€"\n');
    const files = await git<GitFile[]>('tree', { repo, ref: 'main', path: 'apps/web' });
    expect(files).toEqual([{ path: 'apps/web/compose.yaml', size: first.length, id: expect.any(String) }]);
  });

  it('refuses when a file changed in the meantime', async () => {
    const files = [{ path: 'apps/web/compose.yaml', before: 'old\n', text: second }];
    expect(await write('main', files)).toEqual({ refused: 'changed' });
    expect(await write('labstead/late', files, 'main')).toEqual({ refused: 'changed' });
    expect(await write('main', [{ path: 'apps/web/compose.yaml', before: null, text: second }])).toEqual({
      refused: 'changed',
    });
    expect(await textOf('apps/web/compose.yaml')).toBe(first);
  });

  it('never fails hard when several commits arrive at the same moment', async () => {
    const waves = Array.from({ length: 6 }, (_, index) => ({
      path: `race/${index}.yaml`,
      before: null,
      text: 'a: 1\n',
    }));
    const write = async (file: object): Promise<number> => {
      for (let attempt = 1; ; attempt++) {
        const made = await git<GitWritten>('commit', { repo, branch: 'main', message: 'Race', files: [file] });
        if ('id' in made) return attempt;
        expect(made).toEqual({ refused: 'changed' });
        if (attempt === 12) throw new Error('Never got through');
      }
    };
    await Promise.all(waves.map(write));
    expect(await git<GitFile[]>('tree', { repo, ref: 'main', path: 'race' })).toHaveLength(waves.length);
  }, 30_000);

  it('proposes, shows and merges a change', async () => {
    const files = [{ path: 'apps/web/compose.yaml', before: first, text: second }];
    await write('labstead/web', files, 'main');
    expect(await textOf('apps/web/compose.yaml', 'main')).toBe(first);
    const pull = await git<{ id: string; link: string }>('pulls.propose', {
      repo,
      branch: 'labstead/web',
      into: 'main',
      title: 'Update web',
      text: 'nginx 1.29.0 to 1.29.1',
    });
    const { pullRequest } = (await stage.collect('pulls')).items;
    expect(pullRequest).toContainEqual(
      expect.objectContaining({ id: `${repo}#${pull.id}`, state: 'pending', into: 'main' }),
    );
    expect(await git<GitPull>('pulls.pull', { repo, id: pull.id })).toMatchObject({
      state: 'open',
      branch: 'labstead/web',
    });
    const { commit } = await git<{ commit: string }>('pulls.merge', { repo, id: pull.id });
    expect(await git<GitPull>('pulls.pull', { repo, id: pull.id })).toMatchObject({ state: 'merged', commit });
    expect(await textOf('apps/web/compose.yaml', 'main')).toBe(second);
  });

  it('sees a conflict and closes the pull request', async () => {
    const path = 'apps/web/compose.yaml';
    await write('labstead/clash', [{ path, before: second, text: second.replace('1.29.1', '1.29.2') }], 'main');
    await write('main', [{ path, before: second, text: second.replace('1.29.1', '1.29.3') }]);
    const { id } = await git<{ id: string }>('pulls.propose', {
      repo,
      branch: 'labstead/clash',
      into: 'main',
      title: 'Clash',
      text: '',
    });
    await expect
      .poll(() => git<GitPull>('pulls.pull', { repo, id }), { timeout: 10_000 })
      .toMatchObject({ merges: 'conflict' });
    await expect(git('pulls.merge', { repo, id })).rejects.toThrow();
    await git('pulls.close', { repo, id });
    expect(await git<GitPull>('pulls.pull', { repo, id })).toMatchObject({ state: 'closed' });
  });

  it('respects a protected branch', async () => {
    await api(server!, 'POST', `/repos/${repo}/branch_protections`, { rule_name: 'main', enable_push: false });
    const before = await textOf('apps/web/compose.yaml');
    const files = [{ path: 'apps/web/compose.yaml', before, text: first }];
    expect(await write('main', files)).toEqual({ refused: 'protected' });
    expect(await write('labstead/safe', files, 'main')).toHaveProperty('id');
    await api(server!, 'DELETE', `/repos/${repo}/branch_protections/main`);
  });

  it('reads commits of a folder with their lines', async () => {
    const list = await git<GitCommit[]>('commits', { repo, path: 'apps/web', limit: 10 });
    expect(list.length).toBeGreaterThanOrEqual(3);
    expect(list[0]).toMatchObject({ author: server!.username, parent: expect.any(String), automatic: false });
    const text = await git<string>('diff', { repo, commit: list[0]!.id });
    expect(text).toContain('+    image: nginx:1.29.3 # keep');
  });

  it('deletes a file', async () => {
    const path = 'apps/umläut ü.yaml';
    expect(await write('main', [{ path, before: 'name: "ü€"\n', text: null }])).toHaveProperty('id');
    await expect(textOf(path)).rejects.toMatchObject({ code: 'missing' });
  });

  it('collects repos and changes that fit their kinds', async () => {
    for (const collection of await stage.collectAll()) {
      expect(collection.error, collection.collector).toBeUndefined();
      expect(collection.problems, collection.collector).toEqual([]);
    }
    expect(stage.one('repo', repo)).toMatchObject({ branch: 'main' });
    expect(stage.all('change').some((item) => item.id.startsWith(`${repo}@`))).toBe(true);
  });

  it('works with a token that may only use repositories', async () => {
    const answer = await fetch(`${server!.url}/api/v1/users/${server!.username}/tokens`, {
      method: 'POST',
      headers: {
        authorization: `Basic ${btoa(`${server!.username}:${server!.password}`)}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ name, scopes: ['write:repository', 'read:user'] }),
    });
    const { sha1 } = (await answer.json()) as { sha1: string };
    const small = await openLive({ address: server!.url, token: sha1 });
    await small.test();
    for (const { error, collector } of await small.collectAll()) expect(error, collector).toBeUndefined();
    const call = (what: string, args: object) => small.call(['git', ...what.split('.')], [args]);
    const before = (await call('read', { repo, path: 'apps/web/compose.yaml' })) as string;
    await call('commit', {
      repo,
      branch: 'labstead/small',
      from: 'main',
      message: 'Small',
      files: [{ path: 'apps/web/compose.yaml', before, text: first }],
    });
    const pull = (await call('pulls.propose', {
      repo,
      branch: 'labstead/small',
      into: 'main',
      title: 'Small',
      text: '',
    })) as {
      id: string;
    };
    expect(await call('pulls.merge', { repo, id: pull.id })).toHaveProperty('commit');
    await small.close();
  });
});
