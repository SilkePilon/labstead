import { openPlugin } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { offsetOf } from '../src/clock.ts';
import { isNewer, sizeOf } from '../src/packages.ts';
import { layoutOf } from '../src/storage.ts';
import { containers, type Login, nas, offer, packages, refuse, storage } from './nas.ts';

const folder = new URL('..', import.meta.url);
const TB = 1000 ** 4;
const fields = { address: 'https://192.0.2.10:5001', user: 'labstead', password: 'secret-password' };

interface Options {
  login?: Login;
  fields?: Record<string, string>;
  seen?: Record<string, object[]>;
  keep?: Record<string, string>;
}

async function open(more: Parameters<typeof nas>[0] = {}, options: Options = {}) {
  const server = nas(more, options.login);
  const plugin = await openPlugin(folder, {
    answers: server.answers,
    fields: { ...fields, ...options.fields },
    ...(options.seen ? { seen: options.seen } : {}),
    ...(options.keep ? { keep: options.keep } : {}),
  });
  const asked = (name: string) => server.calls.filter(([one]) => one === name).map(([, values]) => values);
  return { plugin, asked, server, [Symbol.asyncDispose]: () => plugin.close() };
}

it('signs in once and shows the whole NAS', async () => {
  await using lab = await open();
  expect(await lab.plugin.test()).toMatchObject({
    name: 'nas',
    version: '7.2.2-72806 Update 2',
    about: 'Synology DS923+',
    same: '0000PDN000001',
  });
  const found = await lab.plugin.collect();
  expect(found.platform).toMatchObject([{ type: 'storage', machines: ['system'] }]);
  expect(found.machine).toMatchObject([
    {
      id: 'system',
      name: 'nas',
      shape: 'nas',
      type: 'physical',
      cpu: 13,
      load: 0.62,
      temperature: 41,
      memorySize: 8_000_000 * 1024,
      memoryUsed: 2_000_000 * 1024,
      download: 125_000,
      chip: 'AMD Ryzen R1600',
      macs: ['02:00:00:00:00:10', '02:00:00:00:00:11'],
      ips: ['192.0.2.10'],
      hostnames: ['nas'],
    },
  ]);
  expect(found.ups).toEqual([]);
  expect(lab.server.logins).toHaveLength(1);
});

it('shows pools, volumes, disks and shared folders', async () => {
  await using lab = await open();
  const found = await lab.plugin.collect('storage');
  expect(found.pool).toMatchObject([
    {
      id: 'reuse_1',
      name: 'Storage pool 1',
      state: 'healthy',
      layout: 'SHR',
      used: 9 * TB,
      size: 24 * TB,
      checkedAt: 1_798_000_000_000,
      disks: ['SERIAL01', 'SERIAL02', 'SERIAL03', 'SERIAL04'],
      cannot: ['stopCheck'],
    },
  ]);
  expect(found.disk![0]).toMatchObject({
    id: 'SERIAL01',
    name: 'Drive 1',
    state: 'healthy',
    type: 'hdd',
    temperature: 35,
    badSectors: 0,
    model: 'ACME EXAMPLE-80',
    pool: 'reuse_1',
  });
  expect(found.disk![0].lifeLeft).toBeUndefined();
  expect(found.volume).toMatchObject([
    { id: 'volume_1', name: 'Volume 1', type: 'volume', used: 9 * TB, pool: 'reuse_1' },
    { name: 'photos', type: 'share', size: 23 * TB, path: '/volume1/photos' },
    { name: 'documents', type: 'share', size: 512_000 * 1024 ** 2 },
  ]);
  expect((await lab.plugin.collect('system')).machine).toMatchObject([{ diskUsed: 9 * TB, diskSize: 23 * TB }]);
});

it('tells what is wrong with a pool and its disks', async () => {
  const ill = storage(4, {
    pool: {
      status: 'degrade',
      summary_status: 'degrade',
      space_status: { summary_status: 'degrade', detail: 'pool_degraded' },
      progress: { percent: '42.5', step: 'repairing' },
    },
    drives: {
      2: { overview_status: 'critical', status: 'critical', smart_status: 'failing' },
      3: { unc: 12 },
      4: { isSsd: true, remain_life: { value: 7, trustable: true }, below_remain_life_thr: true },
    },
  });
  await using lab = await open({ 'SYNO.Storage.CGI.Storage load_info': ill });
  const found = await lab.plugin.collect('storage');
  expect(found.pool).toMatchObject([{ state: 'rebuilding', progress: 42.5 }]);
  expect(found.disk).toMatchObject([
    { state: 'healthy' },
    { state: 'failed', problem: 'Critical' },
    { state: 'degraded', problem: '12 bad sectors' },
    { state: 'degraded', lifeLeft: 7, type: 'ssd', problem: 'Almost worn out' },
  ]);
});

it('works on an empty NAS of DSM 6 without containers', async () => {
  const none = ['SYNO.Docker.Container list', 'SYNO.Docker.Container stats', 'SYNO.Core.TaskScheduler list'];
  await using lab = await open(
    {
      ...Object.fromEntries(none.map((name) => [name, refuse(102)])),
      'SYNO.Storage.CGI.Storage load_info': { disks: [], storagePools: [], volumes: [] },
      'SYNO.Storage.CGI.Storage get_sche_task_list': refuse(103),
      'SYNO.Storage.CGI.Smart.Scheduler list': { items: [], total: 0 },
      'SYNO.Core.Share list': { shares: [], total: 0 },
      'SYNO.Core.Package list': { packages: [], total: 0 },
      'SYNO.Core.SyslogClient.Log list': { items: [], total: 0 },
    },
    { login: { version: 6 } },
  );
  const found = await lab.plugin.collect();
  expect([found.pool, found.disk, found.volume, found.app, found.part, found.job, found.event]).toEqual(
    Array(7).fill([]),
  );
  expect(lab.plugin.sent.some(({ path }) => path === '/webapi/auth.cgi')).toBe(true);
});

it('explains a wrong password, a blocked address and missing rights', async () => {
  await using wrong = await open({}, { login: { error: 400 } });
  await expect(wrong.plugin.test()).rejects.toMatchObject({ code: 'login', message: expect.stringContaining('wrong') });
  await using blocked = await open({}, { login: { error: 407 } });
  await expect(blocked.plugin.test()).rejects.toMatchObject({ code: 'denied' });
  await using plain = await open({ 'SYNO.Core.System.Status get': refuse(105) });
  await expect(plain.plugin.test()).rejects.toThrow('Add this account to the group administrators');
  await using other = await open();
  other.plugin.answer('GET /webapi/query.cgi', 'hello');
  await expect(other.plugin.test()).rejects.toMatchObject({ code: 'answer' });
});

it('uses a two-step code once and then the trusted device', async () => {
  const login = { code: '123456', device: 'trusted-device' };
  await using none = await open({}, { login });
  await expect(none.plugin.test()).rejects.toThrow('Enter a two-step code');
  await using old = await open({}, { login, fields: { code: '000000' } });
  await expect(old.plugin.test()).rejects.toThrow('wrong or too old');
  await using lab = await open({}, { login, fields: { code: '123 456' } });
  await lab.plugin.test();
  expect(lab.server.logins[0]).toMatchObject({ otp_code: '123456', enable_device_token: 'yes' });
  lab.server.sessions.clear();
  await lab.plugin.test();
  expect(lab.server.logins.at(-1)).toMatchObject({ device_id: 'trusted-device' });
  expect(lab.server.logins.at(-1)).not.toHaveProperty('otp_code');
});

it('signs in again when the session ends', async () => {
  await using lab = await open();
  await lab.plugin.collect('storage');
  lab.server.sessions.clear();
  await lab.plugin.collect('storage');
  expect(lab.server.logins).toHaveLength(2);
});

it('shows containers and packages as apps', async () => {
  await using lab = await open();
  await lab.plugin.collect('apps');
  const { app, part } = await lab.plugin.collect('apps');
  expect(app!.map(({ name }) => name)).toEqual(['Immich', 'Jellyfin', 'Synology Photos']);
  expect(app![0]).toMatchObject({ state: 'running', link: 'http://192.0.2.10:2283', memory: 400 * 1024 ** 2 });
  expect(app![1].cpu).toBeCloseTo(0.3);
  expect(app![2]).toMatchObject({ id: 'package/SynologyPhotos', state: 'running', version: '1.9.1-10918' });
  expect(part).toHaveLength(3);
  expect(JSON.stringify([app, part])).not.toContain('never-shown');
});

it('leaves containers to the Docker plugin when that sees them', async () => {
  const from = [{ plugin: 'docker', connection: 'other', id: 'x' }];
  const part = [{ kind: 'part', id: 'x', name: 'x', containerId: containers[0]!.id, from }];
  await using lab = await open({}, { seen: { part } });
  const found = await lab.plugin.collect('apps');
  expect(found.app!.map(({ name }) => name)).toEqual(['Synology Photos']);
  expect(found.part).toEqual([]);
});

it('controls containers, packages and the NAS', async () => {
  const ok = Object.fromEntries(
    [
      'SYNO.Docker.Container restart',
      'SYNO.Docker.Container stop',
      'SYNO.Core.Package.Control stop',
      'SYNO.Core.System reboot',
      'SYNO.Core.System shutdown',
    ].map((name) => [name, null]),
  );
  await using lab = await open(ok);
  const { app } = await lab.plugin.collect('apps');
  await lab.plugin.collect('system');
  await lab.plugin.act('restart', `app:${app![1].id}`);
  expect(lab.asked('SYNO.Docker.Container restart')).toEqual([{ name: 'jellyfin' }]);
  await lab.plugin.act('stop', `app:${app![0].id}`);
  expect(lab.asked('SYNO.Docker.Container stop')).toHaveLength(2);
  await lab.plugin.act('reboot', 'machine:system');
  await lab.plugin.act('shutdown', 'machine:system');
  expect(lab.asked('SYNO.Core.System reboot')).toHaveLength(1);
  expect(lab.asked('SYNO.Core.System shutdown')).toHaveLength(1);
});

it('waits until a package has stopped', async () => {
  let status = 'running';
  await using lab = await open({
    'SYNO.Core.Package list': () => ({
      packages: packages.map((one) => ({ ...one, additional: { ...one.additional, status } })),
    }),
    'SYNO.Core.Package.Control stop': () => {
      status = 'stop';
      return null;
    },
  });
  await lab.plugin.collect('apps');
  await lab.plugin.act('stop', 'app:package/SynologyPhotos');
  expect(lab.asked('SYNO.Core.Package.Control stop')).toEqual([{ id: 'SynologyPhotos' }]);
});

it('reads logs in order', async () => {
  await using lab = await open();
  const { app } = await lab.plugin.collect('apps');
  const lines = await lab.plugin.lines('app', app![1].id);
  expect(lines.map(({ text }) => text)).toEqual(['starting', 'ready']);
});

it('checks pools and tests disks', async () => {
  await using lab = await open({
    'SYNO.Storage.CGI.Pool data_scrubbing': null,
    'SYNO.Core.Storage.Disk do_smart_test': null,
  });
  await lab.plugin.collect('storage');
  await lab.plugin.act('check', 'pool:reuse_1');
  await lab.plugin.act('test', 'disk:SERIAL02', { length: 'long' });
  expect(lab.asked('SYNO.Storage.CGI.Pool data_scrubbing')).toEqual([{ space_id: 'reuse_1', force: false }]);
  expect(lab.asked('SYNO.Core.Storage.Disk do_smart_test')).toEqual([{ device: '/dev/sdb', type: 'extend' }]);
});

it('stops a running check through the volume when the pool has only that', async () => {
  const busy = storage(4, {
    pool: { raidType: 'single', deploy_path: 'volume_1', scrubbingStatus: 'manual_running' },
  });
  await using lab = await open({
    'SYNO.Storage.CGI.Storage load_info': busy,
    'SYNO.Storage.CGI.Volume cancel_data_scrubbing': null,
  });
  const { pool } = await lab.plugin.collect('storage');
  expect(pool![0].cannot).toEqual(['check']);
  await lab.plugin.act('stopCheck', 'pool:reuse_1');
  expect(lab.asked('SYNO.Storage.CGI.Volume cancel_data_scrubbing')).toEqual([{ space_id: 'reuse_1' }]);
});

it('shows tasks without backups, runs and switches them', async () => {
  await using lab = await open({
    'SYNO.Core.TaskScheduler run': null,
    'SYNO.Core.TaskScheduler set_enable': null,
  });
  await lab.plugin.collect('system');
  const { job } = await lab.plugin.collect('jobs');
  expect(job).toMatchObject([
    { id: 'scrub/reuse_1', state: 'succeeded', nextAt: 1_801_000_000_000 },
    { id: 'smart/3', name: 'Disk test', nextAt: Date.UTC(2027, 0, 29, 3) },
    { id: 'task/11', name: 'Clean downloads', state: 'succeeded', took: 5000, lastAt: Date.UTC(2027, 0, 1, 2, 0, 1) },
  ]);
  await lab.plugin.act('run', 'job:task/11');
  await lab.plugin.act('disable', 'job:task/11');
  expect(lab.asked('SYNO.Core.TaskScheduler run')).toEqual([{ tasks: [{ id: 11, real_owner: 'root' }] }]);
  expect(lab.asked('SYNO.Core.TaskScheduler set_enable')).toEqual([
    { status: [{ id: 11, real_owner: 'root', enable: false }] },
  ]);
});

it('shows events without names and addresses of people', async () => {
  await using lab = await open();
  await lab.plugin.collect('system');
  const { event } = await lab.plugin.collect('events');
  expect(event).toMatchObject([
    { type: 'reboot', name: 'Started', at: Date.UTC(2027, 0, 1, 8) },
    { type: 'outage', level: 'look' },
    { type: 'other', level: 'bad', reason: 'System failed to start Plex.' },
  ]);
});

it('shows a UPS on battery', async () => {
  await using lab = await open({
    'SYNO.Core.ExternalDevice.UPS get': {
      enable: true,
      status: 'usb_ups_status_battery',
      charge: 84,
      runtime: 1260,
      manufacture: 'ACME',
      model: 'UPS 700',
    },
  });
  expect((await lab.plugin.collect('system')).ups).toMatchObject([
    { name: 'ACME UPS 700', onBattery: true, charge: 84, runtime: 1_260_000, machines: ['system'] },
  ]);
});

const photos = { 'SYNO.Core.Package.Server list': { packages: [offer('SynologyPhotos', '1.9.2-11000')] } };

it('offers updates of DSM and of packages', async () => {
  await using lab = await open({
    ...photos,
    'SYNO.Core.Upgrade.Server check': {
      update: {
        available: true,
        reboot: 'now',
        version: 'DSM 7.2.2-72806 Update 4',
        version_details: { isSecurityVersion: true },
      },
    },
  });
  const { update } = await lab.plugin.collect('updates');
  expect(update).toMatchObject([
    {
      id: 'system',
      type: 'appliance',
      installed: '7.2.2-72806 Update 2',
      available: '7.2.2-72806 Update 4',
      needs: ['oneway', 'reboot', 'outage', 'security'],
      cannot: ['updates'],
    },
    { id: 'package/SynologyPhotos', available: '1.9.2-11000', size: 'patch', app: 'package/SynologyPhotos' },
  ]);
  expect(update![1].notes).toBe('Fixed Issues\n- Fixed a crash & more.');
  await expect(lab.plugin.call('updates.install', { update: update![0] })).rejects.toThrow(
    'Install DSM updates in DSM',
  );
});

it('installs a package the way Package Center does', async () => {
  let version = '1.9.1-10918';
  await using lab = await open({
    ...photos,
    'SYNO.Core.Package list': () => ({
      packages: packages.map((one) => (one.id === 'SynologyPhotos' ? { ...one, version } : one)),
    }),
    'SYNO.Core.Package.Installation get_queue': { queue: [{ pkg: 'SynologyPhotos' }], conflicted_pkgs: [] },
    'SYNO.Core.Package.Installation check': { volume_path: '/volume1' },
    'SYNO.Core.Package.Installation upgrade': () => {
      version = '1.9.2-11000';
      return { taskid: '@SYNOPKG_DOWNLOAD_SynologyPhotos', progress: 0 };
    },
  });
  const { update } = await lab.plugin.collect('updates');
  await lab.plugin.call('updates.install', { update: update![0] });
  expect(lab.asked('SYNO.Core.Package.Installation upgrade')).toMatchObject([
    { name: 'SynologyPhotos', volume_path: '/volume1', blqinst: true, installrunpackage: true, beta: false },
  ]);
});

it('does not install a package that changes others', async () => {
  await using lab = await open({
    ...photos,
    'SYNO.Core.Package.Installation get_queue': { queue: [{ pkg: 'PHP8.2' }, { pkg: 'SynologyPhotos' }] },
  });
  const { update } = await lab.plugin.collect('updates');
  await expect(lab.plugin.call('updates.install', { update: update![0] })).rejects.toThrow('Other packages');
  expect(lab.asked('SYNO.Core.Package.Installation upgrade')).toEqual([]);
});

it('compares versions, layouts and clocks', () => {
  expect([isNewer('1.0.12-0338', '1.0.10-0314'), isNewer('1.0.9-1', '1.0.10-1'), isNewer('1.0-1', '1.0-1')]).toEqual([
    true,
    false,
    false,
  ]);
  expect([sizeOf('1.9.1-1', '2.0.0-1'), sizeOf('1.9.1-1', '1.9.1-2')]).toEqual(['major', 'build']);
  expect(['raid_5', 'shr_with_2_disk_protect', 'basic'].map(layoutOf)).toEqual(['RAID 5', 'SHR-2', 'Basic']);
  expect(offsetOf('Fri Oct 23 23:00:47 2026', Date.UTC(2026, 9, 24, 4, 0, 46))).toBe(-5 * 3_600_000);
});
