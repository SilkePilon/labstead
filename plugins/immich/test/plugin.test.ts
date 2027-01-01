import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const answers = await fixture(new URL('fixtures/v4.json', import.meta.url));
const open = (more = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:2283', key: 'test' },
  });
const queue = (name: string, more = {}, isPaused = false) => ({
  name,
  isPaused,
  statistics: { active: 0, completed: 0, failed: 0, delayed: 0, waiting: 0, paused: 0, ...more },
});

test('shows recorded counts, storage and queues', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '4.0.1', cannot: [] });
  const { stat, folder, quota, job } = await plugin.collect();
  expect(stat!.map(({ id, value }) => [id, value]).slice(0, 3)).toEqual([
    ['photos', 6],
    ['videos', 0],
    ['users', 1],
  ]);
  expect(folder).toMatchObject([{ type: 'photos', items: 6, largest: [{ name: 'Alex', items: 6 }] }]);
  expect(quota).toEqual([]);
  expect(job).toHaveLength(10);
  expect(job!.filter(({ state }) => state === 'failed').map(({ id, problem }) => [id, problem])).toEqual([
    ['faceDetection', '6 failed in Immich. Machine learning may not answer'],
    ['smartSearch', '6 failed in Immich. Machine learning may not answer'],
    ['ocr', '6 failed in Immich. Machine learning may not answer'],
  ]);
});

test('reads every state of a queue', async () => {
  await using plugin = await open({
    'GET /api/queues': [
      queue('thumbnailGeneration', { active: 2, waiting: 1200, failed: 1 }),
      queue('metadataExtraction', { waiting: 6 }, true),
      queue('videoConversion', { paused: 4 }, true),
      queue('smartSearch', { failed: 1500 }),
      queue('notifications'),
      queue('backgroundTask', { active: 1 }),
      queue('backupDatabase', { failed: 1 }),
      queue('somethingNew', { active: 1 }),
    ],
  });
  expect((await plugin.collect('queues')).job).toMatchObject([
    { name: 'Thumbnails', state: 'running', waiting: 1200, active: 2, failures: 1, cannot: ['run'] },
    { name: 'Metadata', state: 'scheduled', enabled: false, waiting: 6, cannot: [] },
    { name: 'Video conversion', waiting: 4, enabled: false },
    { name: 'Smart search', state: 'failed', problem: '1500 failed in Immich' },
    { name: 'Background tasks', state: 'running', cannot: ['run', 'disable'] },
  ]);
});

test('shows how full the storage of a user is', async () => {
  const user = { userId: 'a', userName: 'Alex', photos: 1, videos: 1, usage: 5e9, quotaSizeInBytes: 20e9 };
  const sam = { ...user, userId: 'b', userName: 'Sam', usage: 9e9, quotaSizeInBytes: null };
  await using plugin = await open({
    'GET /api/server/statistics': { photos: 2, videos: 2, usage: 14e9, usageByUser: [user, sam] },
  });
  const { quota, folder } = await plugin.collect('library');
  expect(quota).toMatchObject([{ name: 'Alex on Immich', used: 25, plan: '20 GB' }]);
  expect(folder![0]!.largest.map(({ name }: { name: string }) => name)).toEqual(['Sam', 'Alex']);
});

test('starts, pauses and resumes', async () => {
  await using plugin = await open({
    'GET /api/queues/smartSearch': queue('smartSearch', { failed: 6 }),
    'GET /api/queues/library': queue('library'),
    'PUT /api/jobs/smartSearch': {},
    'PUT /api/jobs/library': {},
    'PUT /api/queues/library': {},
  });
  await plugin.collect('queues');
  await plugin.act('run', 'smartSearch');
  await plugin.act('run', 'library');
  await plugin.act('disable', 'library');
  await plugin.act('enable', 'library');
  expect(plugin.changes.map(({ path, body }) => [path, body])).toEqual([
    ['/api/jobs/smartSearch', { command: 'clear-failed', force: false }],
    ['/api/jobs/smartSearch', { command: 'start', force: false }],
    ['/api/jobs/library', { command: 'start', force: false }],
    ['/api/queues/library', { isPaused: true }],
    ['/api/queues/library', { isPaused: false }],
  ]);
});

test('says what is wrong', async () => {
  await using plugin = await open();
  plugin.answer('GET /api/api-keys/me', { permissions: ['queue.read'] });
  expect(await plugin.test()).toMatchObject({ cannot: ['run', 'enable', 'disable'] });
  plugin.answer('GET /api/queues', reply(404));
  await expect(plugin.test()).rejects.toThrow('This version is too old, 2.4 or newer is needed');
  plugin.answer('GET /api/queues', '<html>');
  await expect(plugin.collect('queues')).rejects.toThrow();
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
