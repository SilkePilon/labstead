import { openPlugin } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { ruleOf } from '../src/jobs.ts';
import { speedOf, versionOf } from '../src/machine.ts';
import { raidState, usedOf } from '../src/storage.ts';
import { cron, DATA, disk, filesystem, nas, raid, refuse } from './nas.ts';

const folder = new URL('..', import.meta.url);
const GIB = 1024 ** 3;
const fields = { address: 'http://192.0.2.10', user: 'labstead', password: 'secret-password' };

async function open(more: Record<string, unknown> = {}, login: Parameters<typeof nas>[1] = {}) {
  const server = nas(more, login);
  const plugin = await openPlugin(folder, { answers: server.answers, fields });
  const asked = (name: string) => server.calls.filter(([one]) => one === name).map(([, params]) => params);
  return { plugin, asked, server, [Symbol.asyncDispose]: () => plugin.close() };
}
const ended = (output: string) => ({
  filename: 'bg',
  pos: output.length,
  output,
  pendingOutput: false,
  running: false,
});

it('shows the server', async () => {
  await using lab = await open();
  expect(await lab.plugin.test()).toEqual({ name: 'store', version: '8.11.0', about: 'openmediavault' });
  await lab.plugin.collect('storage');
  const { machine } = await lab.plugin.collect('system');
  expect(machine).toMatchObject([
    {
      name: 'store',
      shape: 'nas',
      osVersion: '8.11.0',
      kernel: '6.12.123+deb13-amd64',
      cpu: 12.5,
      threads: 2,
      load: 0.5,
      memoryUsed: GIB,
      diskUsed: GIB,
      diskSize: 4 * GIB,
      macs: ['02:00:00:00:00:10'],
      ips: ['192.0.2.10'],
      hostnames: ['store', 'store.home.example'],
    },
  ]);
});

it('shows RAID, file systems, disks and shared folders', async () => {
  await using lab = await open();
  const found = await lab.plugin.collect('storage');
  expect(found.pool).toMatchObject([
    { id: '/dev/md0', name: 'md0', state: 'healthy', layout: 'Mirror', disks: ['DISK1', 'DISK2'], size: 2 * GIB },
  ]);
  expect(found.disk).toMatchObject([
    { id: 'DISK1', name: 'sda', model: 'EXAMPLE-2G', temperature: 31, state: 'healthy', pool: '/dev/md0' },
    { id: 'DISK2', pool: '/dev/md0' },
    { id: 'DISK3' },
  ]);
  expect(found.disk![2].pool).toBeUndefined();
  expect(found.volume).toMatchObject([
    { name: 'data', used: GIB / 2, size: 2 * GIB, pool: '/dev/md0' },
    { name: 'media', state: 'healthy' },
    { name: 'photos', type: 'share', path: `${DATA}/photos/`, pool: '/dev/md0' },
  ]);
});

it('tells what is broken', async () => {
  await using lab = await open({
    'MdMgmt.enumerateDevices': [raid({ state: 'clean, degraded', devices: ['/dev/sda'] })],
    'Smart.getList': { total: 2, data: [disk(1), disk(2, { overallstatus: 'BAD_SECTOR', temperature: '' })] },
    'FileSystemMgmt.getList': {
      total: 2,
      data: [
        filesystem('data', 'md0'),
        filesystem('media', 'sdc', { status: 3, mounted: false, used: '-1', size: '-1' }),
      ],
    },
    'Services.getStatus': { total: 1, data: [{ name: 'samba', title: 'SMB/CIFS', enabled: true, running: false }] },
  });
  const found = await lab.plugin.collect('storage', 'services');
  expect(found.pool).toMatchObject([{ state: 'degraded', problem: '1 of 2 disks' }]);
  expect(found.disk![1]).toMatchObject({ state: 'degraded', problem: 'Has bad sectors' });
  expect(found.volume).toMatchObject([{ state: 'degraded' }, { state: 'failed', problem: 'The disk is missing' }, {}]);
  expect(found.issue).toMatchObject([{ name: 'SMB/CIFS', level: 'bad' }]);
});

it('works without the RAID plugin and without disks', async () => {
  const none = { total: 0, data: [] };
  await using lab = await open({
    'MdMgmt.enumerateDevices': refuse(500, "RPC service 'MdMgmt' not found."),
    'FileSystemMgmt.getList': none,
    'Smart.getList': none,
    'ShareMgmt.getList': none,
    'Cron.getList': none,
    'Smart.getScheduleList': none,
    'Apt.enumerateUpgraded': refuse(500, 'The index of upgradeable packages does not exist.'),
  });
  const found = await lab.plugin.collect();
  expect([found.pool, found.disk, found.volume, found.job, found.update]).toEqual(Array(5).fill([]));
});

it('explains a wrong password, a second step and missing rights', async () => {
  const signIn = async (login: Parameters<typeof nas>[1]) => {
    await using lab = await open({}, login);
    await lab.plugin.call('connect.session');
    return lab.asked('Session.login')[0];
  };
  expect(await signIn({})).toMatchObject({ username: 'labstead' });
  await expect(signIn({ status: 400 })).rejects.toMatchObject({
    code: 'login',
    message: expect.stringContaining('wrong'),
  });
  await expect(signIn({ status: 429 })).rejects.toMatchObject({ code: 'limit' });
  await expect(signIn({ entry: { status: 'challengeRequired', challenge: { kind: 'totp' } } })).rejects.toThrow(
    'Use an account without it',
  );
  await expect(signIn({ entry: { status: 'authenticated', permissions: { role: 'user' } } })).rejects.toThrow(
    'openmediavault-admin',
  );
  await using other = await open();
  other.plugin.answer('POST /rpc.php', '<html></html>');
  await expect(other.plugin.test()).rejects.toThrow('There is no openmediavault');
});

it('shows tasks without backups and runs them with their output', async () => {
  await using lab = await open({ 'Cron.execute': 'bg', 'Exec.getOutput': ended('cleaned\ndone\n') });
  const { job } = await lab.plugin.collect('jobs');
  expect(job).toMatchObject([
    { id: 'task/one', name: 'Clean up', schedule: '30 4 * * *', state: 'scheduled' },
    { id: 'task/three', name: 'exit 3', schedule: '0 0 * * *', enabled: false },
    { id: 'smart/four', name: 'Short test of sda', schedule: '0 2 * * 7' },
  ]);
  await lab.plugin.act('run', 'job:task/one');
  expect(lab.asked('Cron.execute')).toEqual([{ uuid: 'one' }]);
  expect(lab.plugin.printed).toEqual(['cleaned', 'done']);
  expect((await lab.plugin.collect('jobs')).job![0].state).toBe('succeeded');
});

it('says why a task failed', async () => {
  const message = "Failed to execute command 'export PATH=/bin; sudo' with exit code '3': oh no";
  await using lab = await open({ 'Cron.execute': 'bg', 'Exec.getOutput': refuse(500, message) });
  await lab.plugin.collect('jobs');
  await expect(lab.plugin.act('run', 'job:task/one')).rejects.toThrow('Exit code 3: oh no');
  expect((await lab.plugin.collect('jobs')).job![0]).toMatchObject({ state: 'failed', problem: 'Exit code 3: oh no' });
});

it('switches a task and applies only that change', async () => {
  const lists = { minute: ['30'], hour: ['4'], dayofmonth: ['*'], month: ['*'], dayofweek: ['*'] };
  await using lab = await open({
    'Cron.get': cron('one', lists),
    'Cron.set': {},
    'Config.applyChangesBg': 'bg',
    'Exec.getOutput': ended(''),
  });
  await lab.plugin.collect('jobs');
  await lab.plugin.act('disable', 'job:task/one');
  expect(lab.asked('Cron.set')).toMatchObject([{ uuid: 'one', enable: false, minute: ['30'] }]);
  expect(lab.asked('Config.applyChangesBg')).toEqual([{ modules: ['cron'], force: false }]);
});

it('checks RAID, reboots and shuts down', async () => {
  await using lab = await open({ 'MdMgmt.setSyncAction': null, 'System.reboot': null, 'System.shutdown': null });
  await lab.plugin.collect('system', 'storage');
  await lab.plugin.act('check', 'pool:/dev/md0');
  await lab.plugin.act('reboot', 'machine:system');
  await lab.plugin.act('shutdown', 'machine:system');
  expect(lab.asked('MdMgmt.setSyncAction')).toEqual([{ devicefile: '/dev/md0', action: 'check' }]);
  expect(lab.asked('System.reboot')).toEqual([{ delay: 0 }]);
  expect(lab.asked('System.shutdown')).toEqual([{ delay: 0 }]);
});

it('shows and installs updates', async () => {
  const waiting = [
    { name: 'curl', oldversion: '8.1', version: '8.2', repository: 'Debian/trixie', size: 1000 },
    { name: 'openssl', oldversion: '3.1', version: '3.2', repository: 'Debian-Security/trixie-security', size: 500 },
    { name: 'openmediavault', oldversion: '8.11.0-3', version: '8.12.0-1', size: 10 },
  ];
  await using lab = await open({
    'Apt.enumerateUpgraded': waiting,
    'Apt.update': 'bg',
    'Apt.upgrade': 'bg',
    'Exec.getOutput': ended('(Reading database ... 5%\nSetting up curl\n'),
  });
  const { update } = await lab.plugin.collect('updates', 'system');
  expect(update).toMatchObject([
    {
      type: 'packages',
      installed: '8.11.0',
      available: '8.12.0',
      fixes: 1,
      needs: ['security', 'oneway'],
      download: 1510,
    },
  ]);
  expect(update![0].packages[0]).toMatchObject({ name: 'openssl', security: true });
  await lab.plugin.act('searchUpdates', 'machine:system');
  await lab.plugin.call('updates.install', { update: update![0] });
  expect([lab.asked('Apt.update'), lab.asked('Apt.upgrade')]).toEqual([[null], [null]]);
  expect(lab.plugin.printed).toEqual(['Setting up curl', 'Setting up curl']);
});

it('reads states, sizes, rules and speeds', () => {
  const states = ['clean', 'clean, degraded', 'clean, degraded, recovering', 'active, resyncing', 'inactive'];
  expect(states.map((state) => raidState({ state }))).toEqual([
    'healthy',
    'degraded',
    'rebuilding',
    'rebuilding',
    'failed',
  ]);
  expect([usedOf({ used: '1.50 GiB' }), usedOf({ used: '-1', size: '10', available: '4' }), usedOf({})]).toEqual([
    1.5 * GIB,
    6,
    undefined,
  ]);
  expect(ruleOf(cron('x', { minute: '5', everynminute: true, hour: '*' }))).toBe('*/5 * * * *');
  expect(ruleOf(cron('x', { execution: 'reboot' }))).toBeUndefined();
  expect(versionOf('7.4.16-1 (Sandworm)')).toBe('7.4.16');
  expect(speedOf({ at: 0, received: 0, sent: 0 }, { at: 2000, received: 400, sent: 200 })).toEqual({
    download: 200,
    upload: 100,
  });
});
