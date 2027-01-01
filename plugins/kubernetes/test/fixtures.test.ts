import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('../', import.meta.url);
const open = async (name: string, settings: Record<string, string> = {}) =>
  openPlugin(folder, {
    settings,
    answers: await fixture(new URL(`./fixtures/${name}.json`, import.meta.url)),
  });
const byId = (items: { id: string }[]) =>
  Object.fromEntries(items.map((item) => [item.id, item])) as Record<string, object>;

test('reads a K3s homelab as apps, not as pods', async () => {
  await using plugin = await open('homelab');
  const { app, machine, part } = await plugin.collect('usage');
  const apps = byId(app!);
  expect(apps['tools/memos']).toMatchObject({
    name: 'Memos',
    state: 'running',
    platform: 'cluster',
    space: 'tools',
    hosts: ['notes.home.example'],
    origin: 'workload',
  });
  expect(apps['web/podinfo']).toMatchObject({
    origin: 'chart',
    chart: 'podinfo',
    chartVersion: '6.15.0',
    version: '6.15.0',
  });
  expect(apps['tools/cyberchef']).toMatchObject({ state: 'down', problem: expect.any(String) });
  expect(apps['home/weather-sync']).toMatchObject({ state: 'down' });
  expect(apps['argocd/argocd']).toMatchObject({ category: 'System' });
  expect(apps['kube-system/cluster']).toMatchObject({
    name: 'K3s',
    category: 'System',
    cannot: expect.arrayContaining(['stop']),
  });
  expect(app!.filter(({ space }) => space === 'argocd')).toHaveLength(1);
  expect(machine).toHaveLength(3);
  expect(machine![0]).toMatchObject({
    type: 'container',
    role: 'Control plane',
    takesApps: true,
    arch: 'amd64',
    cpu: expect.any(Number),
    memoryUsed: expect.any(Number),
  });
  expect(machine![0]).not.toHaveProperty('machineId');
  expect(part!.filter((one) => one.app === 'tools/memos')).toMatchObject([
    { type: 'pod', volumes: ['tools/memos-data'], mounts: [{ inside: '/var/opt/memos', volume: 'tools/memos-data' }] },
  ]);
});

test('carries the repository of a chart that was entered by hand', async () => {
  await using plugin = await open('homelab', { charts: 'podinfo=oci://ghcr.io/stefanprodan/charts' });
  const { app } = await plugin.collect('usage');
  expect(app!.find(({ id }) => id === 'web/podinfo')).toMatchObject({
    chart: 'podinfo',
    chartSource: 'oci://ghcr.io/stefanprodan/charts',
  });
  expect(app!.find(({ id }) => id === 'tools/memos')).not.toHaveProperty('chartSource');
});

test('reads jobs, volumes, addresses and the platform', async () => {
  await using plugin = await open('homelab');
  await plugin.collect('usage');
  const { job, route, platform } = await plugin.collect('work');
  const { volume } = await plugin.collect('storage');
  expect(platform).toMatchObject([{ id: 'cluster', name: 'K3s', type: 'cluster', shared: true }]);
  expect(job).toMatchObject([
    {
      id: 'media/photo-index',
      name: 'Photo Index',
      enabled: true,
      every: 300_000,
      runs: expect.arrayContaining([expect.objectContaining({ result: expect.stringMatching(/succeeded|failed/) })]),
    },
  ]);
  expect(byId(route!)['Ingress/tools/memos/notes.home.example']).toMatchObject({
    app: 'tools/memos',
    host: 'notes.home.example',
    reach: 'local',
    target: 'memos.tools.svc:80',
    encrypted: false,
  });
  expect(byId(volume!)['tools/memos-data']).toMatchObject({
    state: 'healthy',
    size: 2 ** 30,
    apps: ['tools/memos'],
    grows: false,
    inUse: true,
    cannot: ['remove'],
  });
});

test('reads a kubeadm cluster made with kind', async () => {
  await using plugin = await open('kind');
  const { app, machine, part } = await plugin.collect('usage');
  const apps = byId(app!);
  expect(apps['kube-system/cluster']).toMatchObject({ name: 'kind', version: 'v1.36.4' });
  expect(part!.filter((one) => one.app === 'kube-system/cluster').length).toBeGreaterThan(8);
  expect(apps['flux-system/flux-system']).toMatchObject({ category: 'System' });
  expect(apps['web/whoami']).toMatchObject({ replicas: 2 });
  expect(machine!.map(({ role, type }) => [role, type])).toEqual([
    ['Control plane', 'container'],
    ['Worker', 'container'],
    ['Worker', 'container'],
  ]);
});

test('joins fifty evictions into a few events and warns about the disks', async () => {
  await using plugin = await open('disk-pressure');
  await plugin.collect('usage');
  const { event, issue } = await plugin.collect('work');
  expect(issue).toHaveLength(3);
  expect(issue![0]).toMatchObject({ name: expect.stringMatching(/^Disk nearly full on /), level: 'look' });
  const evictions = event!.filter(({ reason }) => reason === 'Evicted, disk of the machine was full');
  expect(evictions.length).toBeGreaterThan(0);
  expect(evictions.length).toBeLessThan(6);
});

test('tells what is wrong with the connection', async () => {
  await using plugin = await open('homelab');
  plugin.break('login');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break(undefined);
  plugin.answer('GET /version', reply(403, { message: 'version is forbidden' }));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'denied' });
});
