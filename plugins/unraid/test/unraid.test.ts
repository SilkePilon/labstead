import { openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { draw } from '../src/graph.ts';
import { poolName } from '../src/storage.ts';
import { bytesOf } from '../src/usage.ts';
import { array, containers, nas, notice, slot } from './nas.ts';

const folder = new URL('..', import.meta.url);
const TB = 1000 ** 4;
const fields = { address: 'http://192.0.2.10', key: 'secret-api-key' };
const guest = 'machine:vm/00000000-0000-4000-8000-0000000000aa';

async function open(
  more: Record<string, unknown> = {},
  options: Parameters<typeof nas>[1] & { seen?: Record<string, object[]> } = {},
) {
  const server = nas(more, options);
  const plugin = await openPlugin(folder, {
    answers: server.answers,
    fields,
    ...(options.seen ? { seen: options.seen } : {}),
  });
  return { plugin, server, [Symbol.asyncDispose]: () => plugin.close() };
}

it('shows the server and its virtual machines', async () => {
  await using lab = await open();
  expect(await lab.plugin.test()).toEqual({
    name: 'tower',
    version: '7.2.3',
    about: 'Unraid',
    same: 'machine-1 tower',
  });
  const found = await lab.plugin.collect('system');
  expect(found.machine).toMatchObject([
    {
      id: 'system',
      name: 'tower',
      shape: 'nas',
      type: 'physical',
      os: 'Unraid',
      osVersion: '7.2.3',
      model: 'ACME Board 1',
      cpu: 14.5,
      temperature: 47,
      memoryUsed: 12_768 * 1024 ** 2,
      download: 125_000,
      macs: ['02:00:00:00:00:10'],
      ips: ['192.0.2.10'],
      cannot: ['start', 'reboot', 'shutdown', 'powerOff'],
    },
    { name: 'Desktop', type: 'virtual', host: 'system', state: 'online', cannot: ['start'] },
    { name: 'Test', state: 'stopped' },
  ]);
  expect(found.machine![0].swapSize).toBeUndefined();
});

it('shows the array, pools, disks and shares', async () => {
  await using lab = await open();
  const found = await lab.plugin.collect('storage');
  expect(found.pool).toMatchObject([
    {
      id: 'array',
      state: 'healthy',
      used: 15 * TB,
      size: 24 * TB,
      layout: '1 parity disk',
      checkedAt: Date.parse('2026-12-01T11:00:00Z'),
      cannot: ['stopCheck'],
    },
    { id: 'pool/cache', name: 'Cache', layout: 'Btrfs, 2 disks', used: 0.4 * TB, size: TB },
  ]);
  expect(found.disk!.map(({ name }) => name)).toEqual([
    'Parity',
    'Disk 1',
    'Disk 2',
    'Disk 3',
    'Cache',
    'Cache 2',
    'Flash',
  ]);
  expect(found.disk![1]).toMatchObject({
    id: 'ACME_EXAMPLE-80_DATA01',
    serial: 'DATA01',
    model: 'ACME EXAMPLE-80',
    type: 'hdd',
    temperature: 31,
    pool: 'array',
  });
  expect(found.disk![6].temperature).toBeUndefined();
  expect(found.volume).toMatchObject([
    { name: 'media', type: 'share', used: 12 * TB, size: 21 * TB, path: '/mnt/user/media' },
    { name: 'appdata' },
  ]);
});

it('tells what is wrong with the array', async () => {
  const lost = array(3, {}, { 2: { status: 'DISK_DSBL', color: 'RED_ON' }, 3: { numErrors: 8 } });
  await using lab = await open({ array: lost });
  const found = await lab.plugin.collect('storage');
  expect(found.pool![0]).toMatchObject({ state: 'degraded', problem: 'Disk 2: Disk is disabled', errors: 8 });
  expect(found.disk!.slice(2, 4)).toMatchObject([{ state: 'failed' }, { state: 'degraded', problem: '8 errors' }]);
  await using two = await open({
    array: array(3, {}, { 1: { status: 'DISK_NP_MISSING' }, 2: { status: 'DISK_DSBL' } }),
  });
  expect((await two.plugin.collect('storage')).pool![0].state).toBe('failed');
  await using off = await open({ array: array(3, { state: 'STOPPED' }) });
  expect((await off.plugin.collect('storage')).pool![0]).toMatchObject({ problem: 'The array is stopped' });
});

it('shows a rebuild with its progress', async () => {
  const now = { status: 'RUNNING', date: '2027-01-01T01:00:00.000Z', duration: 600, errors: 0, progress: 33 };
  await using lab = await open({
    array: array(3, { parityCheckStatus: now }, { 2: { status: 'DISK_INVALID' } }),
  });
  const found = await lab.plugin.collect('storage', 'jobs');
  expect(found.pool![0]).toMatchObject({ state: 'rebuilding', progress: 33, cannot: ['check'] });
  expect(found.job).toMatchObject([{ id: 'parity', state: 'running', cannot: ['run', 'enable', 'disable'] }]);
});

it('shows parity checks as a job', async () => {
  await using lab = await open();
  expect((await lab.plugin.collect('jobs')).job).toMatchObject([
    { state: 'succeeded', took: 36_000_000, runs: [{ result: 'succeeded' }, { result: 'failed' }] },
  ]);
  await using none = await open({
    array: array(1, { parities: [slot('PARITY', 0, 'parity', 'x', { status: 'DISK_NP' })] }),
  });
  expect((await none.plugin.collect('jobs')).job).toEqual([]);
});

it('works without array, Docker and virtual machines', async () => {
  const bare = array(0, { parities: [], caches: [], boot: null, parityCheckStatus: null });
  await using lab = await open({ array: bare, shares: [], docker: null, vms: null, notifications: { list: [] } });
  const found = await lab.plugin.collect();
  expect([found.pool, found.disk, found.volume, found.app, found.part, found.update, found.issue]).toEqual(
    Array(7).fill([]),
  );
  expect(found.machine).toHaveLength(1);
});

it('leaves out what an older version does not know', async () => {
  await using lab = await open({}, { missing: ['networkInterfaces', 'network', 'isUpdateAvailable', 'packages'] });
  const found = await lab.plugin.collect('system', 'apps');
  expect(found.machine![0].name).toBe('tower');
  expect(found.app).toHaveLength(2);
  const count = lab.server.queries.length;
  await lab.plugin.collect('apps');
  expect(lab.server.queries.length).toBe(count + 1);
});

it('explains a wrong key, missing rights and a server without API', async () => {
  const message = 'x-api-key is invalid';
  await using wrong = await open({}, { errors: [{ message, extensions: { code: 'UNAUTHENTICATED' } }] });
  await expect(wrong.plugin.test()).rejects.toMatchObject({ code: 'login' });
  await using weak = await open({}, { errors: [{ message: 'Forbidden resource', extensions: { code: 'FORBIDDEN' } }] });
  await expect(weak.plugin.collect('storage')).rejects.toMatchObject({ code: 'denied' });
  await using old = await open();
  old.plugin.answer('POST /graphql', reply(404, 'Not found'));
  await expect(old.plugin.test()).rejects.toThrow('This Unraid has no API');
  old.plugin.answer('POST /graphql', '<html></html>');
  await expect(old.plugin.test()).rejects.toMatchObject({ code: 'answer' });
});

it('shows containers as apps with their use', async () => {
  await using lab = await open();
  const found = await lab.plugin.collect('apps');
  expect(found.app).toMatchObject([
    { id: 'jellyfin', name: 'Jellyfin', state: 'running', link: 'http://192.0.2.10:8096' },
    { name: 'Nextcloud', state: 'stopped', version: '31.0.2' },
  ]);
  expect(found.part![0].containerId).toBe('1'.repeat(64));
  expect(found.update).toMatchObject([{ app: 'jellyfin', type: 'app', tracking: 'digest' }]);
  await lab.plugin.collect('usage');
  expect((await lab.plugin.collect('apps')).app![0]).toMatchObject({ cpu: 0.35, memory: 512 * 1024 ** 2 });
});

it('leaves containers to the Docker plugin when that sees them', async () => {
  const from = [{ plugin: 'docker', connection: 'other', id: 'x' }];
  const part = [{ kind: 'part', id: 'x', name: 'x', containerId: '2'.repeat(64), from }];
  await using lab = await open({}, { seen: { part } });
  const found = await lab.plugin.collect('apps', 'usage');
  expect([found.app, found.part, found.update]).toEqual([[], [], []]);
});

it('controls containers and virtual machines', async () => {
  await using lab = await open();
  await lab.plugin.collect('apps', 'system');
  await lab.plugin.act('restart', 'app:jellyfin');
  await lab.plugin.act('start', 'app:nextcloud');
  await lab.plugin.act('reboot', guest);
  await lab.plugin.act('powerOff', guest);
  expect(lab.server.changes).toMatchObject([
    { query: expect.stringContaining('docker { restart('), variables: { id: '1'.repeat(64) } },
    { query: expect.stringContaining('docker { start('), variables: { id: '2'.repeat(64) } },
    { query: expect.stringContaining('vm { reboot('), variables: { id: '00000000-0000-4000-8000-0000000000aa' } },
    { query: expect.stringContaining('vm { forceStop(') },
  ]);
});

it('checks parity, installs an update and archives a notification', async () => {
  await using lab = await open();
  const { update, issue } = await lab.plugin.collect('storage', 'apps', 'notices');
  await lab.plugin.act('check', 'pool:array');
  await lab.plugin.call('updates.install', { update: update![0] });
  await lab.plugin.act('resolve', `issue:${issue![0].id}`);
  expect(lab.server.changes.map(({ query }) => query)).toEqual([
    'mutation { parityCheck { start(correct: true) } }',
    expect.stringContaining('updateContainer(id: $id)'),
    expect.stringContaining('archiveNotification(id: $id)'),
  ]);
});

it('shows warnings that nothing else shows', async () => {
  await using lab = await open({
    notifications: {
      list: [
        notice('a', 'ALERT', 'Unraid Disk 2 error', 'Alert [TOWER] - Disk 2 in error state', 'ACME (sdc)'),
        notice('b', 'WARNING', 'Docker', 'Notice [TOWER] - Version update 1.2'),
        notice('c', 'INFO', 'Parity', 'Notice [TOWER] - Parity check finished'),
      ],
    },
  });
  const { issue } = await lab.plugin.collect('notices');
  expect(issue).toMatchObject([
    { id: 'a', name: 'Unraid Disk 2 error', level: 'bad', why: 'Disk 2 in error state. ACME (sdc)' },
  ]);
});

it('reads logs', async () => {
  await using lab = await open();
  await lab.plugin.collect('apps');
  expect((await lab.plugin.lines('app', 'jellyfin')).map(({ text }) => text)).toEqual(['starting', 'ready']);
});

it('shows a UPS on battery', async () => {
  await using lab = await open({
    upsDevices: [
      {
        id: 'UPS 700',
        name: 'UPS 700',
        model: 'UPS 700',
        status: 'ONBATT',
        battery: { chargeLevel: 80, estimatedRuntime: 1200 },
        power: { inputVoltage: 0, loadPercentage: 22, currentPower: 90 },
      },
    ],
  });
  expect((await lab.plugin.collect('system')).ups).toMatchObject([
    { onBattery: true, charge: 80, runtime: 1_200_000, power: 90, machines: ['system'] },
  ]);
});

it('draws queries and reads sizes and names', () => {
  const tree = { a: { b: true, c: { d: true } } } as const;
  expect(draw(tree).text).toBe('query {\n  a {\n    b\n    c {\n      d\n    }\n  }\n}');
  expect(draw(tree, new Set(['a.c.d'])).text).toBe('query {\n  a {\n    b\n  }\n}');
  expect(['512MiB / 2GiB', '1.5GB / 2GB', '-- / --'].map(bytesOf)).toEqual([512 * 1024 ** 2, 1.5e9, undefined]);
  expect(['cache', 'cache2', 'nvme_pool12'].map(poolName)).toEqual(['cache', 'cache', 'nvme_pool']);
  expect(containers).toHaveLength(2);
});
