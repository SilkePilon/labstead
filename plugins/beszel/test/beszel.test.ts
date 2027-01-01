import { openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { measure } from '../src/machines.ts';

const folder = new URL('..', import.meta.url);
const address = 'http://192.0.2.10:8090';
const GIB = 2 ** 30;
const MINUTE = 60_000;
const text = (time: number) => new Date(time).toISOString().replace('T', ' ');
const records = (...items: object[]) => ({ items, page: 1, perPage: 500, totalItems: -1, totalPages: -1 });
const list = (collection: string, more = '') =>
  `GET /api/collections/${collection}/records?perPage=500&skipTotal=1&page=1${more}`;

const atlas = {
  id: 'sysatlas',
  name: 'atlas',
  status: 'up',
  host: '192.0.2.20',
  info: { u: 3600, cpu: 12, v: '0.22.0' },
};
const details = {
  system: 'sysatlas',
  hostname: 'atlas',
  os_name: 'Debian GNU/Linux 13 (trixie)',
  kernel: '6.12.63',
  cpu: 'Intel(R) N100',
  arch: 'x86_64',
  threads: 4,
  memory: 16 * GIB,
};
const stats = {
  cpu: 12.5,
  la: [0.5, 0.4, 0.3],
  mem: [16 * GIB, 4 * GIB, 2 * GIB, 0],
  swap: [2 * GIB, GIB],
  d: 100,
  du: 40,
  efs: { data: { d: 900, du: 60 } },
  b: [200, 1000],
  t: { coretemp_core_0: 48, coretemp_package_id_0: 51, nvme_composite: 60 },
  f: { fan1: 900, fan2: 0 },
  g: { '0': { n: 'GPU', u: 30 } },
  cpus: [10, 15, 12, 13],
};
const container = (id: string, name: string, more = {}) => ({
  id,
  system: 'sysatlas',
  name,
  image: `registry.example.com/${name}:1.2`,
  status: 'Up 3 hours',
  health: 0,
  stack: '',
  ports: '',
  cpu: 2,
  memory: 64,
  ...more,
});
const now = Date.now();
const base = {
  'GET /api/beszel/info': { key: 'ssh-ed25519 AAAA', v: '0.22.0' },
  [list('systems')]: records(atlas),
  [list('system_details')]: records(details),
  [list('system_details', '&fields=system,threads')]: records(details),
  [list('containers')]: records(),
  [list('smart_devices')]: records(),
  [list('alerts', '&filter=triggered=true')]: records(),
};
const STATS = 'GET /api/collections/system_stats/records';
const open = (more = {}, options: { fields?: Record<string, string>; seen?: Record<string, object[]> } = {}) =>
  openPlugin(folder, {
    answers: { ...base, [STATS]: records(), ...more },
    fields: { address, key: 'test', ...options.fields },
    ...(options.seen && { seen: options.seen }),
  });

it('reads the values of a machine', () => {
  expect(measure(stats as never)).toEqual({
    cpu: 12.5,
    load: 0.5,
    memorySize: 16 * GIB,
    memoryUsed: 4 * GIB,
    swapSize: 2 * GIB,
    swapUsed: GIB,
    diskSize: 1000 * GIB,
    diskUsed: 100 * GIB,
    upload: 200,
    download: 1000,
    temperature: 51,
    gpu: 30,
    fan: 900,
  });
  const old = measure({ cpu: 1, m: 8, mu: 2, s: 0, d: 50, du: 5 });
  expect(old).toMatchObject({ memorySize: 8 * GIB, memoryUsed: 2 * GIB, diskUsed: 5 * GIB });
  expect(old).not.toHaveProperty('swapSize');
});

it('shows machines with their newest values', async () => {
  const sample = (system: string, age: number, more = {}) => ({
    system,
    created: text(now - age),
    stats: { ...stats, ...more },
  });
  await using plugin = await open({
    [list('systems')]: records(
      atlas,
      { ...atlas, id: 'sysjuno', name: 'juno', status: 'down', host: '172.18.0.4' },
      { ...atlas, id: 'sysluna', name: 'luna', status: 'paused', info: { h: '0123456789ab' } },
    ),
    [list('system_details')]: records(details, {
      ...details,
      system: 'sysjuno',
      os_name: 'Alpine Linux v3.25 (containerized)',
    }),
    [STATS]: records(
      sample('sysatlas', MINUTE),
      sample('sysatlas', 2 * MINUTE, { cpu: 99 }),
      sample('sysjuno', MINUTE),
    ),
  });
  const { machine } = await plugin.collect('machines');
  expect(machine).toMatchObject([
    {
      name: 'atlas',
      state: 'online',
      cpu: 12.5,
      os: 'Debian',
      osVersion: '13',
      arch: 'amd64',
      chip: 'Intel(R) N100',
      ips: ['192.0.2.20'],
      bootedAt: now - MINUTE - 3_600_000,
      perThread: [{ cpu: 10 }, { cpu: 15 }, { cpu: 12 }, { cpu: 13 }],
    },
    { name: 'juno', state: 'offline' },
    { name: 'luna', state: 'stopped', hostnames: ['luna'] },
  ]);
  for (const name of ['cpu', 'ips', 'os']) expect(machine![1]).not.toHaveProperty(name);
});

it('takes the history from the right resolution', async () => {
  const asked: string[] = [];
  await using plugin = await open({
    [STATS]: ({ query }: { query?: Record<string, unknown> }) => {
      asked.push(String(query?.filter));
      return records({ created: text(now - MINUTE), stats }, { created: text(now), stats: {} });
    },
  });
  const read = (field: string, hours: number) =>
    plugin.call('history.read', {
      item: { kind: 'machine', id: 'sysatlas" || "' },
      field,
      from: now - hours * 60 * MINUTE,
      to: now,
      step: MINUTE,
    });
  expect(await read('memoryUsed', 0.5)).toEqual([[now - MINUTE, 4 * GIB]]);
  for (const hours of [6, 20, 100, 600]) await read('cpu', hours);
  expect(asked.map((filter) => /type="(\w+)"/.exec(filter)?.[1])).toEqual(['1m', '10m', '20m', '120m', '480m']);
  expect(asked[0]).toContain('system="sysatlas"');
  expect(await read('locked', 1)).toEqual([]);
});

it('groups the containers of a stack into an app', async () => {
  await using plugin = await open({
    [list('containers')]: records(
      container('aaaaaaaaaaaa', 'shop-web-1', { stack: 'shop', ports: '8088', health: 3 }),
      container('bbbbbbbbbbbb', 'shop-cache-1', { stack: 'shop', image: 'redis:8' }),
      container('cccccccccccc', 'broken', { status: 'Exited (3) 2 minutes ago', cpu: 0, memory: 0 }),
    ),
  });
  const { app, part } = await plugin.collect('containers');
  const shop = app!.find(({ space }) => space === 'shop');
  expect(shop).toMatchObject({
    state: 'down',
    problem: 'Health check failed',
    machine: 'sysatlas',
    memory: 128 * 2 ** 20,
    addresses: ['192.0.2.20:8088'],
  });
  expect(shop.cpu).toBeCloseTo(0.16);
  expect(app!.find(({ name }) => name === 'Broken')).toMatchObject({ state: 'down', problem: 'Exit code 3' });
  expect(part).toHaveLength(3);
  expect(part![0]).toMatchObject({ containerId: 'aaaaaaaaaaaa', version: '1.2' });
});

it('leaves out containers that the Docker plugin shows', async () => {
  const from = [{ plugin: 'docker', connection: 'd', id: 'web' }];
  const seen = { part: [{ kind: 'part', id: 'web', name: 'web', containerId: `aaaaaaaaaaaa${'0'.repeat(52)}`, from }] };
  await using plugin = await open({ [list('containers')]: records(container('aaaaaaaaaaaa', 'web')) }, { seen });
  const { app = [], part = [] } = await plugin.collect('containers');
  expect([app, part]).toEqual([[], []]);
});

it('shows no containers of a machine that is off', async () => {
  await using plugin = await open({
    [list('systems')]: records({ ...atlas, status: 'paused' }),
    [list('containers')]: records(container('aaaaaaaaaaaa', 'web')),
  });
  expect((await plugin.collect('containers')).app ?? []).toEqual([]);
});

it('shows disks with the words of Scrutiny', async () => {
  const device = { system: 'sysatlas', capacity: 4e12, temp: 33, hours: 100 };
  await using plugin = await open({
    [list('smart_devices')]: records(
      {
        ...device,
        id: 'd1',
        name: '/dev/nvme0',
        model: 'Fast disk',
        type: 'nvme',
        state: 'PASSED',
        serial: 'SN-1',
        attributes: [
          { n: 'PercentageUsed', rv: 7 },
          { n: 'MediaErrors', rv: 0 },
          { n: 'DataUnitsWritten', rv: 1000 },
        ],
      },
      {
        ...device,
        id: 'd2',
        name: '/dev/sda',
        type: 'sat',
        state: 'PASSED',
        attributes: [{ id: 197, n: 'Current_Pending_Sector', rv: 8 }],
      },
      { ...device, id: 'd3', name: '/dev/sdb', type: 'sat', state: 'FAILED', attributes: null },
      { ...device, id: 'd4', name: '/dev/sdc', type: 'sat', state: 'UNKNOWN', attributes: [] },
    ),
  });
  const { disk } = await plugin.collect('disks');
  expect(disk).toMatchObject([
    { state: 'healthy', type: 'ssd', lifeLeft: 93, written: 512_000_000, badSectors: 0, serial: 'SN-1' },
    { state: 'degraded', problem: '8 sectors cannot be read' },
    { state: 'failed', problem: 'The disk reports that it will fail' },
    { name: '/dev/sdc' },
  ]);
  expect(disk![3]).not.toHaveProperty('state');
});

it('shows raised alerts in words, but not that a machine is offline', async () => {
  const alert = (id: string, name: string, value = 0) => ({
    id,
    system: 'sysatlas',
    name,
    value,
    triggered: true,
    updated: text(now - MINUTE),
  });
  await using plugin = await open({
    [list('alerts', '&filter=triggered=true')]: records(
      alert('a', 'CPU', 80),
      alert('b', 'Battery', 20),
      alert('c', 'ContainerHealth'),
      alert('d', 'PackageUpdates', 5),
      alert('e', 'Status'),
    ),
  });
  expect((await plugin.collect('alerts')).issue).toMatchObject([
    { name: 'Processor of atlas', why: 'Above 80%', since: now - MINUTE, machine: 'sysatlas' },
    { name: 'Battery of atlas', why: 'Below 20%' },
    { name: 'A container is not healthy on atlas' },
    { name: 'Package updates on atlas' },
  ]);
});

it('reads logs', async () => {
  const logs = '2027-01-01T10:00:00.000000000Z one\n2027-01-01T10:00:01.000000000Z two\n';
  await using plugin = await open({
    [list('containers')]: records(container('aaaaaaaaaaaa', 'web')),
    'GET /api/beszel/containers/logs?system=sysatlas&container=aaaaaaaaaaaa': { logs },
  });
  await plugin.collect('containers');
  expect(await plugin.lines('part', 'sysatlas/aaaaaaaaaaaa', { lines: 1 })).toMatchObject([
    { text: 'two', time: Date.UTC(2027, 0, 1, 10, 0, 1) },
  ]);
});

it('signs in with a password when there is no key', async () => {
  const login = 'POST /api/collections/users/auth-with-password';
  const fields = { user: 'alex@example.com', password: 'made-up', key: '' };
  await using plugin = await open({ [login]: { token: 'made-up-token' } }, { fields });
  expect(await plugin.call('connect.session')).toMatchObject({ headers: { Authorization: 'made-up-token' } });
  expect(plugin.changes).toMatchObject([{ body: { identity: 'alex@example.com' } }]);
  expect(await plugin.test()).toEqual({ version: '0.22.0', about: '1 system' });
  await using wrong = await open({ [login]: reply(400, { message: 'Failed to authenticate.' }) }, { fields });
  await expect(wrong.call('connect.session')).rejects.toThrow('The email address or password is wrong');
  await using keyed = await open();
  expect(await keyed.call('connect.session')).not.toHaveProperty('headers');
  expect(keyed.sent).toEqual([]);
});

it('says what is wrong', async () => {
  await using locked = await open({ 'GET /api/beszel/info': reply(401) });
  await expect(locked.test()).rejects.toMatchObject({ code: 'login' });
  await using other = await open({ [list('systems')]: {} });
  await expect(other.test()).rejects.toThrow('There is no Beszel at this address');
  await using empty = await open({ [list('systems')]: records() });
  expect(await empty.test()).toMatchObject({ about: '0 systems' });
});
