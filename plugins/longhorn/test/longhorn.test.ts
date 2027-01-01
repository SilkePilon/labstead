import { openPlugin } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { answers, engine, GB, node, replica, volume } from './objects.ts';

const folder = new URL('../', import.meta.url);
const claims = ['media/photos', 'media/movies', 'data/postgres', 'tools/notes'];
const seen = { volume: claims.map((id) => ({ id, name: id.split('/')[1], state: 'healthy' })) };
const all = {
  volumes: [
    volume('pvc-1', { claim: 'media/photos' }),
    volume('pvc-2', { claim: 'media/movies', robustness: 'degraded' }),
    volume('pvc-3', { claim: 'data/postgres', robustness: 'degraded' }),
    volume('pvc-4', {
      claim: 'tools/notes',
      robustness: 'degraded',
      conditions: [
        {
          type: 'Scheduled',
          status: 'False',
          reason: 'ReplicaSchedulingFailure',
          message: 'insufficient storage; precheck new replica failed',
        },
      ],
    }),
    volume('left-over', { state: 'detached', robustness: 'unknown' }),
  ],
  replicas: [
    ...['rack-1', 'rack-2', 'rack-3'].map((name) => replica('pvc-1', name)),
    replica('pvc-2', 'rack-1'),
    replica('pvc-2', 'rack-2', { healthyAt: '' }),
    replica('pvc-3', 'rack-1'),
    replica('pvc-3', 'rack-3', { failedAt: '2027-01-01T01:00:00Z' }),
    replica('pvc-4', 'rack-1'),
    replica('left-over', 'rack-1'),
  ],
  engines: [
    engine('pvc-1', { 'rack-1': 'RW', 'rack-2': 'RW', 'rack-3': 'RW' }),
    engine(
      'pvc-2',
      { 'rack-1': 'RW', 'rack-2': 'WO' },
      { rebuildStatus: { 'tcp://10.42.0.2:10000': { isRebuilding: true, progress: 42, state: 'in_progress' } } },
    ),
    engine('pvc-3', { 'rack-1': 'RW', 'rack-3': 'ERR' }),
    engine('pvc-4', { 'rack-1': 'RW' }),
  ],
  nodes: [
    node('rack-1'),
    node('rack-2', { free: 5, disk: [{ type: 'Schedulable', status: 'False', reason: 'DiskPressure' }] }),
    node('rack-3', {
      conditions: [
        {
          type: 'RequiredPackages',
          status: 'False',
          reason: 'PackagesNotInstalled',
          message: 'Missing packages: [open-iscsi]',
        },
      ],
    }),
  ],
};

test('tells why volumes are degraded', async () => {
  await using plugin = await openPlugin(folder, { answers: answers(all), seen });
  const { items } = await plugin.stage.collect('volumes');
  const byId = Object.fromEntries(items.volume!.map((item) => [item.id, item]));
  expect(byId['media/photos']).toMatchObject({ state: 'healthy', copies: 3, wantedCopies: 3, cannot: ['rebuild'] });
  expect(byId['media/movies']).toMatchObject({ state: 'rebuilding', copies: 1, problem: 'A copy is rebuilding, 42%' });
  expect(byId['data/postgres']).toMatchObject({ state: 'degraded', copies: 1, problem: 'The copy on rack-3 failed' });
  expect(byId['tools/notes']).toMatchObject({ state: 'degraded', problem: 'Not enough space for another copy' });
});

test('shows disks, lost volumes and missing packages', async () => {
  await using plugin = await openPlugin(folder, { answers: answers(all) });
  const { pool, unused, issue, volume: loose } = await plugin.collect('storage');
  expect(pool).toMatchObject([
    { id: 'rack-1/default-disk-1', state: 'healthy', used: 40 * GB, size: 100 * GB, machine: 'rack-1' },
    { state: 'degraded', problem: 'Too little free space for new copies' },
    { state: 'healthy' },
  ]);
  expect(unused).toMatchObject([{ id: 'longhorn/left-over', size: 4 * GB, type: 'volumes' }]);
  expect(loose).toMatchObject([{ id: 'longhorn/left-over', inUse: false, used: 4 * GB }]);
  expect(issue).toMatchObject([
    { machine: 'rack-3', level: 'bad', why: 'A package that Longhorn needs is missing: [open-iscsi]' },
  ]);
});

test('rebuilds by removing only the failed copy', async () => {
  await using plugin = await openPlugin(folder, {
    answers: {
      ...answers(all),
      'DELETE /apis/longhorn.io/v1beta2/namespaces/longhorn-system/replicas/pvc-3-r-rack-3': {},
    },
  });
  const item = (id: string) => ({ kind: 'volume', id, name: id, from: [] });
  const run = plugin.call('actions.rebuild.run', { item: item('data/postgres'), input: {} });
  await expect
    .poll(() => plugin.changes.map(({ method, path }) => `${method} ${path}`))
    .toEqual(['DELETE /apis/longhorn.io/v1beta2/namespaces/longhorn-system/replicas/pvc-3-r-rack-3']);
  plugin.answer('GET /apis/longhorn.io/v1beta2/volumes', {
    metadata: {},
    items: [volume('pvc-3', { claim: 'data/postgres' })],
  });
  await run;
  plugin.answer('GET /apis/longhorn.io/v1beta2/volumes', { metadata: {}, items: all.volumes });
  await expect(plugin.call('actions.rebuild.run', { item: item('tools/notes'), input: {} })).rejects.toThrow(
    'Not enough space for another copy',
  );
  await expect(plugin.call('actions.rebuild.run', { item: item('longhorn/left-over'), input: {} })).rejects.toThrow(
    'only rebuilt while an app uses the volume',
  );
});
