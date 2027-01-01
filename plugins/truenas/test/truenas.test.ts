import { openPlugin } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { issueOf, titleOf } from '../src/alerts.ts';
import { thin } from '../src/history.ts';
import { liveOf } from '../src/machine.ts';
import { sizeOf } from '../src/updates.ts';
import { app, faulted, job, leaf, nas, pool, refused } from './server.ts';

const folder = new URL('..', import.meta.url);
const GIB = 1024 ** 3;
const fields = { address: 'https://192.0.2.10', user: 'labstead', key: 'secret-api-key' };

async function open(more: Record<string, unknown> = {}, other: Partial<typeof fields> = {}) {
  const { answers, calls } = nas(more);
  const plugin = await openPlugin(folder, { answers, fields: { ...fields, ...other } });
  const asked = (method: string) => calls.filter(([name]) => name === method).map(([, ...params]) => params);
  return { plugin, asked, [Symbol.asyncDispose]: () => plugin.close() };
}

it('signs in and shows the whole server', async () => {
  await using lab = await open();
  expect(await lab.plugin.test()).toMatchObject({ name: 'nas', version: '25.10.10', same: expect.any(String) });
  expect(lab.asked('auth.login_ex')[0]).toMatchObject([{ mechanism: 'API_KEY_PLAIN', username: 'labstead' }]);
  const found = await lab.plugin.collect();
  expect(found.platform).toMatchObject([{ type: 'storage', version: '25.10.10', machines: ['system'] }]);
  expect(found.machine).toMatchObject([
    {
      id: 'system',
      name: 'nas',
      shape: 'nas',
      type: 'physical',
      model: 'Mini Server',
      macs: ['02:00:00:00:00:10'],
      ips: ['192.0.2.10'],
      diskUsed: 4 * GIB,
      diskSize: 20 * GIB,
    },
    { id: 'vm/1', type: 'virtual', host: 'system', state: 'stopped', threads: 2, macs: ['02:00:00:00:00:aa'] },
  ]);
  expect(found.app).toMatchObject([
    {
      id: 'jellyfin',
      name: 'Jellyfin',
      state: 'running',
      version: '12.3.0',
      image: 'docker.io/jellyfin/jellyfin',
      link: 'http://192.0.2.10:30013/',
      addresses: ['192.0.2.10:30013'],
    },
  ]);
});

it('shows pools, disks and datasets', async () => {
  await using lab = await open();
  const found = await lab.plugin.collect('storage');
  expect(found.pool).toMatchObject([
    {
      state: 'healthy',
      used: 4 * GIB,
      size: 20 * GIB,
      layout: 'RAIDZ1',
      disks: ['{serial}DISK1', '{serial}DISK2', '{serial}DISK3'],
      checkedAt: 1_798_700_600_000,
      cannot: ['stopCheck'],
    },
  ]);
  expect(found.disk).toMatchObject([
    { id: '{serial}DISK1', state: 'healthy', temperature: 34, pool: 'tank', serial: 'DISK1' },
    {},
    {},
    { type: 'usb' },
  ]);
  expect(found.disk![3].state).toBeUndefined();
  expect(found.volume).toMatchObject([
    { id: 'tank/media', name: 'media', type: 'share', size: 19 * GIB },
    { id: 'tank/documents', type: 'dataset', size: 2 * GIB },
  ]);
});

it('tells which disk failed', async () => {
  const ill = pool({ status: 'DEGRADED', healthy: false, status_detail: 'A device has failed.' }, [
    leaf('sda'),
    faulted,
    leaf('sdd'),
  ]);
  await using lab = await open({ 'pool.query': [ill] });
  const found = await lab.plugin.collect('storage');
  expect(found.pool).toMatchObject([{ state: 'degraded', errors: 4, problem: 'A device has failed.' }]);
  expect(found.disk!.map(({ state }) => state)).toEqual(['healthy', 'failed', 'healthy', undefined]);
});

it('works on a server without pools, apps and machines', async () => {
  const nothing = ['pool.query', 'pool.dataset.query', 'app.query', 'vm.query', 'pool.scrub.query', 'cronjob.query'];
  await using lab = await open(Object.fromEntries(nothing.map((name) => [name, []])));
  const found = await lab.plugin.collect();
  expect(found.machine).toHaveLength(1);
  expect(found.machine![0].diskSize).toBeUndefined();
  expect([found.pool, found.volume, found.app, found.job]).toEqual([[], [], [], []]);
});

it('never sends a key without encryption', async () => {
  for (const address of ['http://192.0.2.10', '192.0.2.10']) {
    await using lab = await open({}, { address });
    await expect(lab.plugin.test()).rejects.toThrow('Use the address with https://');
    expect(lab.plugin.sent).toEqual([]);
  }
});

it('explains a wrong key, too many sign-ins and missing rights', async () => {
  await using wrong = await open({ 'auth.login_ex': { response_type: 'AUTH_ERR' } });
  await expect(wrong.plugin.test()).rejects.toMatchObject({ code: 'login' });
  await using busy = await open({ 'auth.login_ex': refused('Rate Limit Exceeded', 'EBUSY') });
  await expect(busy.plugin.test()).rejects.toMatchObject({ code: 'limit' });
  await using reader = await open({ 'app.stop': refused('[EACCES] Not authorized', 'EACCES') });
  await reader.plugin.collect('system');
  await expect(reader.plugin.act('stop', 'app:jellyfin')).rejects.toMatchObject({ code: 'denied' });
});

it('controls apps and machines', async () => {
  await using lab = await open({ 'app.stop': 7, 'app.redeploy': 7, 'vm.start': null, 'system.reboot': 8 });
  await lab.plugin.collect('system');
  await lab.plugin.act('stop', 'app:jellyfin');
  await lab.plugin.act('restart', 'app:jellyfin');
  await lab.plugin.act('start', 'machine:vm/1');
  await lab.plugin.act('reboot', 'machine:system');
  expect(lab.asked('app.stop')).toEqual([['jellyfin']]);
  expect(lab.asked('app.redeploy')).toEqual([['jellyfin']]);
  expect(lab.asked('vm.start')).toEqual([[1]]);
  expect(lab.asked('system.reboot')).toHaveLength(1);
});

it('says why a task failed', async () => {
  await using lab = await open({
    'app.stop': 7,
    'core.get_jobs': [job(7, { state: 'FAILED', error: '[EFAULT] The app does not answer' })],
  });
  await lab.plugin.collect('system');
  await expect(lab.plugin.act('stop', 'app:jellyfin')).rejects.toThrow('The app does not answer');
});

it('runs disk checks and cron jobs', async () => {
  await using lab = await open({
    'pool.scrub.scrub': 7,
    'cronjob.run': 7,
    'pool.scrub.update': {},
    'cronjob.update': {},
    'core.get_jobs': [job(5, { method: 'cronjob.run', arguments: [1], state: 'FAILED', error: 'exit 1' })],
  });
  const { job: jobs } = await lab.plugin.collect('storage', 'jobs');
  expect(jobs).toMatchObject([
    { id: 'scrub/1', state: 'succeeded', schedule: '0 0 * * 7', took: 600_000 },
    { id: 'cron/1', name: 'Nightly cleanup', state: 'failed', schedule: '0 4 * * *', problem: 'exit 1' },
  ]);
  await lab.plugin.act('check', 'pool:tank');
  await lab.plugin.act('run', 'job:scrub/1');
  await lab.plugin.act('run', 'job:cron/1');
  await lab.plugin.act('disable', 'job:cron/1');
  await lab.plugin.act('disable', 'job:scrub/1');
  expect(lab.asked('pool.scrub.scrub')).toEqual([
    ['tank', 'START'],
    ['tank', 'START'],
  ]);
  expect(lab.asked('cronjob.run')).toEqual([[1]]);
  expect(lab.asked('cronjob.update')).toEqual([[1, { enabled: false }]]);
  expect(lab.asked('pool.scrub.update')).toEqual([[1, { enabled: false }]]);
});

const newer = {
  code: 'NORMAL',
  status: { new_version: { version: '25.10.11', release_notes_url: 'https://example.com/notes', manifest: {} } },
  error: null,
};

it('offers updates of the system and of apps', async () => {
  await using lab = await open({
    'update.status': newer,
    'app.query': [app({ upgrade_available: true, latest_version: '1.5.0' })],
    'app.upgrade_summary': { latest_version: '1.5.0', latest_human_version: '12.4.0_1.5.0', changelog: null },
    'app.upgrade': 7,
  });
  const { update } = await lab.plugin.collect('updates');
  expect(update).toMatchObject([
    { id: 'system', type: 'appliance', installed: '25.10.10', available: '25.10.11', size: 'patch' },
    { id: 'app/jellyfin', type: 'app', installed: '12.3.0', available: '12.4.0', size: 'minor', affects: ['jellyfin'] },
  ]);
  await lab.plugin.call('updates.install', { update: update![1] });
  expect(lab.asked('app.upgrade')).toEqual([['jellyfin']]);
});

it('has no updates on 25.04 and when the update server is silent', async () => {
  await using old = await open({ 'update.status': refused('', '', -32601) });
  expect((await old.plugin.collect('updates')).update).toEqual([]);
  await using silent = await open({
    'update.status': { code: 'ERROR', status: null, error: { reason: 'No network' } },
  });
  expect((await silent.plugin.collect('updates')).update).toEqual([]);
});

it('does not update while a pool is ill', async () => {
  await using lab = await open({
    'update.status': newer,
    'pool.query': [pool({ status: 'DEGRADED', healthy: false })],
  });
  const { update } = await lab.plugin.collect('updates');
  expect(update![0].checks).toMatchObject([{ result: 'stop' }]);
  await expect(lab.plugin.call('updates.install', { update: update![0] })).rejects.toThrow('Repair pool tank first');
  expect(lab.asked('update.run')).toEqual([]);
});

it('turns alerts into issues', () => {
  const alert = {
    uuid: 'a',
    klass: 'SMBDeprecatedProtocol',
    level: 'WARNING',
    dismissed: false,
    formatted: 'Old <b>protocol</b> &quot;SMB1&quot; is on..',
    text: '',
    datetime: { $date: 1 },
  };
  expect(issueOf(alert)).toMatchObject({
    name: 'SMB deprecated protocol',
    level: 'look',
    why: 'Old protocol "SMB1" is on.',
  });
  expect(issueOf({ ...alert, dismissed: true })).toBeUndefined();
  expect(issueOf({ ...alert, level: 'INFO' })).toBeUndefined();
  expect(issueOf({ ...alert, klass: 'VolumeStatus' })).toBeUndefined();
  expect(titleOf('BootPoolStatus')).toBe('Boot pool status');
});

it('counts the cache of ZFS as free memory', () => {
  const card = { received_bytes_rate: 100, sent_bytes_rate: 50 };
  expect(
    liveOf({
      cpu: { cpu: { usage: 12, temp: null }, cpu0: { usage: 10, temp: 41 }, cpu1: { usage: 14, temp: 44 } },
      memory: { physical_memory_total: 100, physical_memory_available: 30, arc_size: 50 },
      interfaces: { enp1s0: card, br0: card },
    }),
  ).toMatchObject({ cpu: 12, temperature: 44, memoryUsed: 20, download: 100, upload: 50 });
});

it('thins history and sizes updates', () => {
  expect(
    thin(
      [
        [0, 1],
        [500, 3],
        [1000, 5],
      ],
      0,
      1000,
    ),
  ).toEqual([
    [0, 2],
    [1000, 5],
  ]);
  expect([sizeOf('25.10.1', '26.0.0'), sizeOf('1.2.3', '1.3.0'), sizeOf('1.2.3', '1.2.4')]).toEqual([
    'major',
    'minor',
    'patch',
  ]);
});
