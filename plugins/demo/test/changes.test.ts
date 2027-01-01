import { expect, test } from 'vitest';
import { byId, open } from './open.ts';

test('an update installs in steps and leaves a change', async () => {
  await using plugin = await open('home');
  const waiting = byId((await plugin.collect()).update!, 'immich');
  await plugin.call('updates.install', { update: waiting });
  const items = await plugin.collect();
  expect(byId(items.update!, 'immich')).toMatchObject({ state: 'installed', installed: waiting.available });
  expect(byId(items.app!, 'immich').version).toBe(waiting.available);
  expect(items.change![0]).toMatchObject({
    type: 'update',
    before: waiting.installed,
    after: waiting.available,
    automatic: false,
  });
});

test('a blocked update says why and waits for the other one', async () => {
  await using plugin = await open('home');
  const { update } = await plugin.collect();
  await expect(plugin.call('updates.install', { update: byId(update!, 'mariadb') })).rejects.toThrow(
    'Requires Nextcloud 34',
  );
  await plugin.call('updates.install', { update: byId(update!, 'nextcloud') });
  const freed = byId((await plugin.collect()).update!, 'mariadb');
  expect(freed.state).toBe('review');
  await plugin.call('updates.install', { update: freed });
  expect(byId((await plugin.collect()).update!, 'mariadb').state).toBe('installed');
});

test('an update can fail, work the second time and be rolled back', async () => {
  await using plugin = await open('home');
  const read = async () => byId((await plugin.collect()).update!, 'paperless');
  const first = await read();
  await expect(plugin.call('updates.install', { update: first })).rejects.toThrow('the database refused');
  expect(await read()).toMatchObject({ state: 'failed', installed: first.installed });
  await plugin.call('updates.install', { update: first });
  expect(await read()).toMatchObject({ state: 'installed', installed: first.available });
  await plugin.call('updates.undo', { update: first });
  expect(await read()).toMatchObject({ state: 'rolledBack', installed: first.installed, available: first.available });
});

test('settings show a small difference in the file, then the app runs with them', async () => {
  await using plugin = await open('home');
  const immich = byId((await plugin.collect()).app, 'immich');
  const { setup, machineLocks } = await plugin.call('setup.read', { item: immich });
  expect(setup.memory).toBe(2304 * 2 ** 20);
  expect(machineLocks.pi).toBe('No build for arm64');
  const change = { memory: 3 * 2 ** 30 };
  const { files } = await plugin.call('setup.plan', { item: immich, change });
  const [{ path, before, after }] = files;
  expect(path).toBe('/opt/stacks/immich/compose.yaml');
  const lines = (text: string) => text.split('\n');
  expect(lines(after).filter((line) => !lines(before).includes(line))).toEqual(['    mem_limit: 3g']);
  await plugin.call('setup.apply', { item: immich, change, files });
  const now = byId((await plugin.collect()).app, 'immich');
  expect(now).toMatchObject({ memoryLimit: 3 * 2 ** 30, state: 'running' });
  const text = new TextDecoder().decode(await plugin.call('files.read', { item: immich, path }));
  expect(text).toBe(after);
});

test('in the cluster the same change goes through a pull request', async () => {
  await using plugin = await open('cluster');
  const n8n = byId((await plugin.collect()).app, 'n8n');
  const { files } = await plugin.call('setup.plan', { item: n8n, change: { memory: 2 * 2 ** 30 } });
  const [{ path, after, before, repo }] = files;
  expect([repo, path]).toEqual(['alex/cluster', 'apps/tools/n8n.yaml']);
  const found = await plugin.call('git.find', { address: 'https://git.example.com/alex/cluster' });
  expect(found).toMatchObject({ repo: 'alex/cluster', branch: 'main', writes: true });
  await plugin.call('git.commit', {
    repo,
    branch: 'n8n-memory',
    from: 'main',
    message: 'Raise memory',
    files: [{ path, before, text: after }],
  });
  const { id } = await plugin.call('git.pulls.propose', {
    repo,
    branch: 'n8n-memory',
    into: 'main',
    title: 'Raise the memory of n8n',
    text: '',
  });
  expect(byId((await plugin.collect()).app, 'n8n').memoryLimit).toBe(2 ** 30);
  const { commit } = await plugin.call('git.pulls.merge', { repo, id });
  const items = await plugin.collect();
  expect(byId(items.app!, 'n8n').memoryLimit).toBe(2 * 2 ** 30);
  expect(byId(items.gitops!, 'n8n').commit).toBe(commit);
  expect(await plugin.call('git.pulls.pull', { repo, id })).toMatchObject({ state: 'merged' });
  const stale = await plugin.call('git.commit', {
    repo,
    branch: 'main',
    message: 'Old',
    files: [{ path, before, text: 'x' }],
  });
  expect(stale).toEqual({ refused: 'changed' });
});

test('an app from the store can be installed and removed', async () => {
  await using plugin = await open('home');
  await plugin.collect();
  const app = {
    id: 'linkding',
    name: 'linkding',
    services: [
      {
        name: 'linkding',
        image: 'sissbruecker/linkding:1.45.0',
        ports: [{ inside: 9090, outside: 9095, web: true }],
        volumes: [{ name: 'data', path: '/etc/linkding/data' }],
      },
    ],
  };
  const { files, warnings } = await plugin.call('installer.plan', { app });
  expect(warnings).toEqual([]);
  expect(files[0].after).toContain('image: docker.io/sissbruecker/linkding:1.45.0');
  await plugin.call('installer.install', { app, files });
  const installed = byId((await plugin.collect()).app, 'linkding');
  expect(installed).toMatchObject({ state: 'running', version: '1.45.0' });
  await plugin.call('installer.remove', { item: installed, data: false });
  expect(byId((await plugin.collect()).app, 'linkding')).toBeUndefined();
});

test('a full volume can be expanded, but not made smaller', async () => {
  await using plugin = await open('cluster');
  await plugin.collect();
  await expect(plugin.act('expand', 'metrics', { size: 1e9 })).rejects.toThrow('has to be larger');
  await plugin.act('expand', 'metrics', { size: 100e9 });
  const metrics = byId((await plugin.collect()).volume!, 'metrics');
  expect(metrics.used / metrics.size).toBeLessThan(0.6);
});
