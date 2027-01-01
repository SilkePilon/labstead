import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

type Row = Record<string, any>;
const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:8265', key: 'test' };
const recorded = await fixture(new URL('fixtures/v3.json', import.meta.url));
const open = (answers: Row = {}) => openPlugin(folder, { fields, answers: { ...recorded, ...answers } });
const NODES = 'GET /api/v2/get-nodes';
const DOCUMENT = 'POST /api/v2/cruddb';
const TABLE = 'POST /api/v2/client/status-tables';

const worker = (more: Row = {}) => ({
  ...{ file: '/media/Moss.mkv', idle: false, workerType: 'transcodecpu', percentage: 42.5, ETA: '0:01:30', fps: 61 },
  ...{ status: 'Processing', originalfileSizeInGbytes: 2, estSize: 0.5, job: { start: 1_798_807_830_605 }, ...more },
});
const nodes = (workers: Row, more: Row = {}) => ({ n1: { nodeName: 'mini', nodePaused: false, workers, ...more } });

test('connects', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ version: '3.14.00' });
  plugin.answer(NODES, reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  for (const other of [reply(404), '<html></html>']) {
    plugin.answer('GET /api/v2/status', other);
    await expect(plugin.test()).rejects.toThrow('There is no Tdarr at this address');
  }
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});

test('shows recorded workers, queues and totals', async () => {
  await using plugin = await open();
  const { conversion, job, stat } = await plugin.collect();
  expect(conversion!.length).toBeGreaterThan(0);
  expect(conversion![0]).toMatchObject({
    name: expect.stringMatching(/^Pioneer One/),
    state: 'running',
    type: 'convert',
  });
  expect(job).toMatchObject([{ id: 'queue', state: 'running', enabled: true }, { id: 'checks' }]);
  expect(stat!.map(({ id }) => id)).toEqual(['saved', 'converted', 'files']);
});

test('tells the progress and sizes of each worker', async () => {
  await using plugin = await open({
    [NODES]: {
      ...nodes({
        a: worker(),
        b: worker({ workerType: 'healthcheckgpu', ETA: 'Calc...', percentage: 0, estSize: 0, fps: 0 }),
        c: worker({ idle: true }),
      }),
      n2: { nodeName: 'nas', nodePaused: false, workers: {} },
    },
  });
  const { conversion } = await plugin.collect('work');
  expect(conversion).toMatchObject([
    {
      ...{ id: 'n1/a', name: 'Moss', progress: 42.5, timeLeft: 90_000, speed: 61, worker: 'a on mini' },
      ...{ size: 2 * 1024 ** 3, newSize: 1024 ** 3 / 2 },
    },
    { id: 'n1/b', type: 'check', progress: 0 },
  ]);
  expect(conversion![1]!.timeLeft).toBeUndefined();
});

test('shows saved space and failed files', async () => {
  await using plugin = await open({
    [DOCUMENT]: { table1Count: 7, table3Count: 5, table6Count: 0, sizeDiff: 123.456, totalTranscodeCount: 80 },
    [TABLE]: {
      totalCount: 5,
      array: [{ _id: '/media/Moss.mkv' }, { _id: '/media/Aune.mkv' }, { _id: '/media/A.mkv' }],
    },
    [NODES]: nodes({}, { nodePaused: true }),
  });
  const { stat, issue, job } = await plugin.collect();
  expect(stat).toMatchObject([{ value: 123.5, unit: 'GB' }, { value: 80 }, { value: 0 }]);
  expect(issue).toMatchObject([{ name: '5 failed conversions', why: 'Moss, Aune, A, 2 more' }]);
  expect(job).toMatchObject([{ waiting: 7, failures: 5, enabled: false, state: 'scheduled' }, { waiting: 0 }]);
});

test('pauses, resumes and cancels', async () => {
  await using plugin = await open({
    [NODES]: nodes({ a: worker() }, { nodePaused: true }),
    'POST /api/v2/update-node': '',
    'POST /api/v2/cancel-worker-item': '',
  });
  await plugin.collect('work');
  await plugin.act('disable', 'job:queue');
  await plugin.act('enable', 'job:queue');
  await plugin.act('cancel', 'n1/a');
  const sent = plugin.changes.map(({ path, body }) => [path, (body as Row).data] as const);
  const changes = sent.filter(([, data]) => data.mode !== 'getById');
  const settings = { collection: 'SettingsGlobalJSONDB', docID: 'globalsettings', mode: 'update' };
  expect(changes).toEqual([
    ['/api/v2/cruddb', { ...settings, obj: { pauseAllNodes: true } }],
    ['/api/v2/update-node', { nodeID: 'n1', nodeUpdates: { nodePaused: false } }],
    ['/api/v2/cruddb', { ...settings, obj: { pauseAllNodes: false } }],
    ['/api/v2/cancel-worker-item', { nodeID: 'n1', workerID: 'a', cause: 'user' }],
  ]);
});
