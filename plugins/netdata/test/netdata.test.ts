import { readFile } from 'node:fs/promises';
import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { PROCESSORS } from '../src/values.ts';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:19999' };
const path = new URL('fixtures/v2.json', import.meta.url);
const answers = await fixture(path);
const { calls } = JSON.parse(await readFile(path, 'utf8')) as {
  calls: Record<string, { $list?: { nodes: { mg: string }[] }[]; nodes: { mg: string }[] }>;
};
const open = (more = {}) => openPlugin(folder, { answers: { ...answers, ...more }, fields });

const NODES = 'GET /api/v2/nodes';
const ALERTS = 'GET /api/v2/alerts?options=instances,values&status=raised';
const keyOf = (word: string) => Object.keys(calls).find((key) => key.includes(word))!;
const SPACE = keyOf('disk.space');
const LIVE = keyOf('system.cpu');
type Nodes = [{ mg: string }, { mg: string }];
const nodesOf = (): Nodes => (calls[NODES]!.$list?.[0] ?? calls[NODES]!).nodes as Nodes;
const GIB = 2 ** 30;
const cell = (value: number | null, flags = 0) => [value, 0, flags];

it('shows all machines behind one parent', async () => {
  await using plugin = await open();
  const [mini, nas] = nodesOf();
  expect(await plugin.test()).toEqual({ version: '2.13.2', same: mini.mg, about: '2 machines' });
  const { machine } = await plugin.collect('machines');
  expect(machine).toHaveLength(2);
  expect(machine![0]).toMatchObject({
    id: mini.mg,
    name: 'mini',
    state: 'online',
    type: 'physical',
    shape: 'mini',
    hostnames: ['mini'],
    threads: 4,
    os: 'Debian',
    osVersion: '13',
    kernel: '6.12.63',
  });
  for (const one of machine!) {
    expect(one.cpu).toBeGreaterThan(0);
    expect(one.cpu).toBeLessThanOrEqual(100);
    expect(one.memoryUsed).toBeGreaterThan(GIB);
    expect(one.diskSize).toBeGreaterThan(one.diskUsed);
    expect(one.bootedAt).toBeLessThan(Date.now());
  }
  expect(machine![0].temperature).toBeGreaterThan(20);
  expect(machine![1]).toMatchObject({ id: nas.mg, name: 'nas' });
});

it('converts units and leaves out waiting for disks', async () => {
  const [mini] = nodesOf();
  const label = (name: string, context: string) => `${name},${mini.mg},${context}`;
  await using plugin = await open({
    [LIVE]: {
      result: {
        labels: [
          'time',
          label('user', 'system.cpu'),
          label('idle', 'system.cpu'),
          label('iowait', 'system.cpu'),
          label('used', 'system.ram'),
          label('used', 'mem.swap'),
          label('free', 'mem.swap'),
          label('received', 'system.net'),
          label('sent', 'system.net'),
          label('load1', 'system.load'),
        ],
        data: [[1_798_804_000, ...[20, 70, 10, 1024, 10, 90, 8, -16].map((value) => cell(value)), cell(null, 1)]],
      },
    },
  });
  const { machine } = await plugin.collect('machines');
  expect(machine![0]).toMatchObject({
    cpu: 20,
    memoryUsed: GIB,
    swapUsed: 10 * 2 ** 20,
    swapSize: 100 * 2 ** 20,
    download: 1000,
    upload: 2000,
  });
  expect(machine![0]).not.toHaveProperty('load');
});

it('counts a disk once and leaves out network storage', async () => {
  const [mini] = nodesOf();
  const mounts = [
    ['ext4', '/', 40, 60],
    ['ext4', '/copy', 40, 60],
    ['xfs', '/data, old', 10, 90],
    ['nfs4', '/media', 500, 500],
  ] as const;
  await using plugin = await open({
    [SPACE]: {
      result: {
        labels: [
          'time',
          ...mounts.flatMap(([type, at]) => ['used', 'avail'].map((name) => `${name},${type},${at},${mini.mg}`)),
        ],
        data: [[1, ...mounts.flatMap(([, , used, avail]) => [cell(used), cell(avail)])]],
      },
    },
  });
  const { machine } = await plugin.collect('machines');
  expect(machine![0]).toMatchObject({ diskUsed: 50 * GIB, diskSize: 200 * GIB });
});

it('knows machines that are gone, virtual ones and containers', async () => {
  const [mini] = nodesOf();
  const node = (nm: string, more: object) => ({ ...mini, mg: nm, nm, ...more });
  await using plugin = await open({
    [NODES]: {
      nodes: [
        node('gone', { state: 'stale' }),
        node('short', { state: 'stale', labels: { _is_ephemeral: 'true' } }),
        node('vm', { hw: { virtualization: 'kvm' } }),
        node('box', { hw: { container: 'lxc' } }),
        node('0123456789ab', {}),
      ],
    },
  });
  const { machine } = await plugin.collect('machines');
  expect(machine).toMatchObject([
    { state: 'offline' },
    { state: 'stopped' },
    { type: 'virtual' },
    { type: 'container' },
    { hostnames: [] },
  ]);
});

it('shows raised alerts at their machine', async () => {
  await using plugin = await open();
  const { issue } = await plugin.collect('alerts');
  const [mini] = nodesOf();
  expect(issue).toMatchObject([
    { name: 'Lab uptime', level: 'bad', machine: mini.mg },
    { name: 'Load is high', level: 'look', id: `${mini.mg}/system.load/lab_load_high` },
  ]);
  plugin.answer(ALERTS, { nodes: [], alert_instances: [] });
  expect((await plugin.collect('alerts')).issue).toEqual([]);
});

it('gives the history in the units of the site', async () => {
  const from = 1_798_800_000_000;
  const asked = (context: string, more = '') =>
    `GET /api/v2/data?after=${from / 1000}&aggregation=${more ? 'max' : 'sum'}&before=${from / 1000 + 120}&format=json2&group_by=dimension&options=minify|unaligned&points=2&scope_contexts=${context}&scope_nodes=m${more}`;
  await using plugin = await open({
    [asked('system.net')]: {
      result: {
        labels: ['time', 'received', 'sent'],
        data: [
          [from / 1000 + 120, cell(8), cell(-8)],
          [from / 1000 + 60, cell(16), cell(null, 1)],
        ],
      },
    },
    [asked('system.hw.sensor.temperature.input', `&scope_labels=${PROCESSORS}`)]: {
      result: { labels: ['time', 'input'], data: [[from / 1000 + 60, cell(51)]] },
    },
  });
  const read = (field: string) =>
    plugin.call('history.read', { item: { kind: 'machine', id: 'm' }, field, from, to: from + 120_000, step: 60_000 });
  expect(await read('download')).toEqual([
    [from + 60_000, 2000],
    [from + 120_000, 1000],
  ]);
  expect(await read('upload')).toEqual([[from + 120_000, 1000]]);
  expect(await read('temperature')).toEqual([[from + 60_000, 51]]);
  expect(await read('pressure')).toEqual([]);
});

it('says what is wrong', async () => {
  await using old = await open({ [NODES]: reply(404) });
  await expect(old.test()).rejects.toThrow('This version is too old, 1.40 or newer is needed');
  await using other = await open({ 'GET /api/v1/info': '<html></html>' });
  await expect(other.test()).rejects.toThrow('There is no Netdata at this address');
  await using locked = await open({ 'GET /api/v1/info': reply(401) });
  await expect(locked.test()).rejects.toMatchObject({ code: 'login' });
  await using broken = await open({ [NODES]: { nodes: null } });
  await expect(broken.collect('machines')).rejects.toThrow('There is no Netdata at this address');
});
