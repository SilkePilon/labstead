import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { spacesOf } from '../src/machines.ts';
import { known, live, measures, ownLabels, upsSeen } from '../src/queries.ts';
import { shortError } from '../src/targets.ts';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:9090' };
const answers = await fixture(new URL('fixtures/v3.json', import.meta.url));
const queries = [
  { name: 'Jobs', query: 'count by (job) (up)', unit: 'targets' },
  { name: 'Wrong', query: 'sum((' },
];

const GIB = 2 ** 30;
const asked = (query: string) => `GET /api/v1/query?query=${query}`;
const vector = (...list: [labels: object, value: number | string][]) => ({
  status: 'success',
  data: { resultType: 'vector', result: list.map(([metric, value]) => ({ metric, value: [1, String(value)] })) },
});
const node = { job: 'node', instance: 'nas.home.example:9100' };
const open = (more = {}, settings = {}) =>
  openPlugin(folder, { answers: { ...answers, [asked(upsSeen)]: vector(), ...more }, fields, settings });

it('shows machines with a node exporter', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '3.17.0' });
  const { machine } = await plugin.collect('machines');
  expect(machine).toMatchObject([
    {
      id: 'node/nas.home.example:9100',
      name: 'nas',
      state: 'online',
      type: 'physical',
      hostnames: ['nas'],
      model: 'Mini PC',
      kernel: '6.12.63',
      threads: 32,
      memorySize: 32 * GIB,
    },
  ]);
  const [one] = machine!;
  expect(one.cpu).toBeGreaterThan(0);
  expect(one.cpu).toBeLessThanOrEqual(100);
  expect(one.temperature).toBeGreaterThan(20);
  expect(one.diskSize).toBeGreaterThan(one.diskUsed);
});

it('shows a machine that stopped as offline, and not as a target too', async () => {
  await using plugin = await open({ [asked(live)]: vector(), [asked('up')]: vector([node, 0]) }, { targets: true });
  const { machine, issue } = await plugin.collect('machines', 'targets');
  expect(machine).toMatchObject([{ state: 'offline' }]);
  expect(machine![0]).not.toHaveProperty('diskUsed');
  expect(issue ?? []).toEqual([]);
});

it('takes a longer window when values come slowly', async () => {
  const cpu = (window: string) => asked(measures.cpu!('', window));
  await using plugin = await open({ [cpu('2m')]: vector(), [cpu('5m')]: vector([node, 12]) });
  expect((await plugin.collect('machines')).machine![0]).not.toHaveProperty('cpu');
  const rest = Object.fromEntries(
    ['download', 'upload'].map((name) => [asked(measures[name]!('', '5m')), vector([node, 1])]),
  );
  for (const [key, value] of Object.entries(rest)) plugin.answer(key, value);
  expect((await plugin.collect('machines')).machine).toMatchObject([{ cpu: 12 }]);
});

it('shows targets that are down by job, and remembers since when', async () => {
  await using plugin = await open();
  const first = await plugin.collect('targets');
  expect(first.issue).toMatchObject([
    { name: 'Target gone.home.example:9100 is down', why: 'Its name does not exist', count: 1 },
    { name: '2 targets of shop are down', count: 2 },
  ]);
  expect(first.stat).toMatchObject([
    { name: 'Targets', value: 5 },
    { name: 'Targets down', value: 3 },
  ]);
  const second = await plugin.collect('targets');
  expect(second.issue![0].since).toBe(first.issue![0].since);
  await using quiet = await open({}, { targets: false });
  const { issue, stat } = await quiet.collect('targets');
  expect([issue ?? [], stat?.length]).toEqual([[], 2]);
});

it('shows targets without the list of targets, as with Thanos', async () => {
  await using plugin = await open({ 'GET /api/v1/targets?state=active': reply(404) });
  const { issue } = await plugin.collect('targets');
  expect(issue).toHaveLength(2);
  expect(issue![0]).not.toHaveProperty('why');
});

it('shows own queries, and says which one is wrong', async () => {
  await using plugin = await open(
    {
      [asked('sum((')]: reply(400, { status: 'error', error: 'parse error: unclosed left parenthesis' }),
      [asked('solar')]: vector([{ place: 'roof' }, 2400]),
      [asked('scalar(two)')]: { status: 'success', data: { resultType: 'scalar', result: [1, '2'] } },
      [asked('0 / 0')]: vector([{}, 'NaN']),
    },
    {
      queries: [
        ...queries,
        { name: 'Solar power', query: 'solar', unit: 'W' },
        { name: 'Two', query: 'scalar(two)' },
        { name: 'Nothing', query: '0 / 0' },
      ],
    },
  );
  const { stat, issue } = await plugin.collect('queries');
  expect(stat!.filter(({ name }) => name.startsWith('Jobs'))).toHaveLength(3);
  expect(stat!.find(({ id }) => id === 'query/Solar power')).toMatchObject({
    name: 'Solar power',
    value: 2400,
    unit: 'W',
  });
  expect(stat!.find(({ id }) => id === 'query/Two')).toMatchObject({ value: 2 });
  expect(stat!.some(({ name }) => name === 'Nothing')).toBe(false);
  expect(issue).toMatchObject([
    { name: 'Query Wrong does not work', why: 'parse error: unclosed left parenthesis', level: 'look' },
  ]);
});

it('gives the history of machines, own queries and any query', async () => {
  const range = { from: 1_798_800_000_000, to: 1_798_800_120_000, step: 60_000 };
  const key = (query: string) => `GET /api/v1/query_range?query=${query}&start=1798800000&end=1798800120&step=60`;
  const matrix = (metric: object) => ({
    data: {
      resultType: 'matrix',
      result: [
        {
          metric,
          values: [
            [1_798_800_060, '5'],
            [1_798_800_120, 'NaN'],
          ],
        },
      ],
    },
  });
  await using plugin = await open(
    {
      [key(measures.cpu!(ownLabels('node', 'a"b:1'), '300s'))]: matrix({}),
      [key('count by (job) (up)')]: matrix({ job: 'shop' }),
      [key('up')]: matrix({ __name__: 'up', job: 'shop' }),
    },
    { queries },
  );
  const read = (kind: string, id: string, field: string) =>
    plugin.call('history.read', { item: { kind, id }, field, ...range });
  const points = [[1_798_800_060_000, 5]];
  expect(await read('machine', 'node/a"b:1', 'cpu')).toEqual(points);
  expect(await read('machine', 'node/a"b:1', 'fan')).toEqual([]);
  expect(await read('stat', 'query/Jobs/[["job","shop"]]', 'value')).toEqual(points);
  expect(await read('stat', 'targets', 'value')).toEqual([]);
  expect(await plugin.call('metrics.query', { query: 'up', ...range })).toEqual([
    { name: 'up', labels: { job: 'shop' }, points },
  ]);
});

it('counts a disk once and a ZFS pool as one', () => {
  const size = (device: string, fstype: string, mountpoint: string, total: number, avail: number) =>
    (['size', 'avail'] as const).map((name) => ({
      labels: { ...node, __name__: `node_filesystem_${name}_bytes`, device, fstype, mountpoint },
      value: name === 'size' ? total : avail,
    }));
  const samples = [
    ...size('/dev/sda1', 'ext4', '/', 100, 60),
    ...size('/dev/sda1', 'ext4', '/etc/hosts', 100, 60),
    ...size('tank/a', 'zfs', '/tank/a', 60, 50),
    ...size('tank/b', 'zfs', '/tank/b', 70, 50),
  ];
  expect([...spacesOf(samples).values()]).toEqual([{ diskUsed: 70, diskSize: 180 }]);
});

it('knows VictoriaMetrics', async () => {
  await using plugin = await open({
    'GET /api/v1/status/buildinfo': { data: { version: '2.24.0' } },
    'GET /metrics': 'vm_app_version{version="victoria-metrics-v1.159.0", short_version="v1.159.0"} 1\n',
  });
  expect(await plugin.test()).toEqual({ name: 'VictoriaMetrics', version: '1.159.0' });
});

it('works without any machine', async () => {
  await using plugin = await open({ [asked(known)]: vector(), [asked('up')]: vector() });
  const { machine, issue, stat } = await plugin.collect('machines', 'targets');
  expect([machine ?? [], issue ?? []]).toEqual([[], []]);
  expect(stat).toMatchObject([{ value: 0 }, { value: 0 }]);
});

it('says what is wrong', async () => {
  const test = asked('vector(1)');
  await using locked = await open({ [test]: reply(401) });
  await expect(locked.test()).rejects.toMatchObject({ code: 'login' });
  await using other = await open({ [test]: '<html></html>' });
  await expect(other.test()).rejects.toThrow();
  await using old = await open({ 'GET /api/v1/status/buildinfo': reply(404) });
  expect(await old.test()).toEqual({});
  expect(shortError('Get "http://x": dial tcp 192.0.2.1:80: connect: connection refused')).toBe(
    'Nothing answers on its port',
  );
  expect(shortError('server returned HTTP status 500')).toBe('server returned HTTP status 500');
});
