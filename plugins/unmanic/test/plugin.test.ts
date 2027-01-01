import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

type Row = Record<string, any>;
const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:8888' };
const recorded = await fixture(new URL('fixtures/v0.4.json', import.meta.url));
const open = (answers: Row = {}) => openPlugin(folder, { fields, answers: { ...recorded, ...answers } });
const API = '/unmanic/api/v2';
const WORKERS = `GET ${API}/workers/status`;
const VERSION = `GET ${API}/version/read`;
const worker = (more: Row = {}) => ({
  ...{
    id: 'W-0',
    name: 'W-Worker-1',
    idle: false,
    paused: false,
    current_file: 'Moss.mkv',
    start_time: '1798807698.1',
  },
  ...{ runners_info: { a: { name: 'Shrink', status: 'in_progress' } }, subprocess: { percent: '42' }, ...more },
});

test('connects', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ version: '0.4.1' });
  for (const other of [reply(404), '<html></html>']) {
    plugin.answer(VERSION, other);
    await expect(plugin.test()).rejects.toThrow('There is no Unmanic at this address');
  }
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});

test('shows recorded conversions, the queue and failures', async () => {
  await using plugin = await open();
  const { conversion, job, stat } = await plugin.collect();
  expect(conversion).toMatchObject([{ name: 'Charge (2022)', state: 'running', step: 'Shrink', cannot: ['resume'] }]);
  expect(job).toMatchObject([
    { id: 'queue', state: 'running', active: 1, enabled: true },
    { id: 'scan', state: 'scheduled', enabled: false },
  ]);
  expect(stat).toMatchObject([{ id: 'converted', unit: 'files' }]);
});

test('shows paused workers, and a queue without work', async () => {
  await using plugin = await open({
    [WORKERS]: { workers_status: [worker({ paused: true }), worker({ id: 'W-1', idle: true, paused: true })] },
    [`POST ${API}/pending/tasks`]: { recordsTotal: 9, recordsFiltered: 7, results: [] },
  });
  const { conversion, job } = await plugin.collect('work');
  expect(conversion).toMatchObject([{ id: 'W-0', name: 'Moss', state: 'paused', progress: 42, cannot: ['pause'] }]);
  expect(job).toMatchObject([{ state: 'scheduled', enabled: false, waiting: 7, active: 0 }]);
  plugin.answer(WORKERS, { workers_status: [] });
  plugin.answer(`POST ${API}/pending/tasks`, { recordsFiltered: 0, results: [] });
  expect(await plugin.collect('work')).toMatchObject({ conversion: [], job: [{ state: 'succeeded', enabled: true }] });
});

test('names recent failures only', async () => {
  const now = Date.now() / 1000;
  await using plugin = await open({
    [`POST ${API}/history/tasks`]: {
      ...{ successCount: 12, failedCount: 2 },
      results: [
        { task_label: 'Moss.mkv', finish_time: now - 60 },
        { task_label: 'Old.mkv', finish_time: now - 30 * 86_400 },
      ],
    },
  });
  const { issue, stat } = await plugin.collect('history');
  expect(issue).toMatchObject([{ name: '1 failed conversion', why: 'Moss', level: 'look' }]);
  expect(stat).toMatchObject([{ value: 12 }]);
});

test('pauses, resumes, cancels and scans', async () => {
  await using plugin = await open({ [WORKERS]: { workers_status: [worker()] } });
  await plugin.collect('work', 'scan');
  const ok = { success: true };
  const calls = ['worker/pause', 'worker/resume', 'worker/pause/all', 'worker/resume/all'];
  for (const call of calls) plugin.answer(`POST ${API}/workers/${call}`, ok);
  plugin.answer(`DELETE ${API}/workers/worker/terminate`, ok);
  plugin.answer(`POST ${API}/pending/rescan`, ok);
  await plugin.act('pause', 'W-0');
  plugin.answer(WORKERS, { workers_status: [worker({ paused: true })] });
  await plugin.collect('work');
  await plugin.act('resume', 'W-0');
  await plugin.act('cancel', 'W-0');
  await plugin.act('disable', 'job:queue');
  await plugin.act('enable', 'job:queue');
  await plugin.act('run', 'job:scan');
  const sent = plugin.changes.filter(({ path }) => !/\/(tasks)$/.test(path ?? ''));
  expect(sent.map(({ method, path, body }) => [method, path?.replace(API, ''), body])).toEqual([
    ['POST', '/workers/worker/pause', { worker_id: 'W-0' }],
    ['POST', '/workers/worker/resume', { worker_id: 'W-0' }],
    ['DELETE', '/workers/worker/terminate', { worker_id: 'W-0' }],
    ['POST', '/workers/worker/pause/all', {}],
    ['POST', '/workers/worker/resume/all', {}],
    ['POST', '/pending/rescan', {}],
  ]);
});
