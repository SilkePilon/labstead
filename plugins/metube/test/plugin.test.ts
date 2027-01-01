import { fixture, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { openClient, type Row } from '../../_downloads/test/suite.ts';

const answers = await fixture(new URL('fixtures/metube.json', import.meta.url));
const fields = { address: 'http://192.0.2.10:8081' };
const open = (more = {}) => openClient('metube', { ...answers, ...more }, fields);
const row = (more: Row) => ({ id: 'x', url: 'https://example.com/v', title: 'Video', status: 'downloading', ...more });
const lists = (more: Row) => ({ 'GET /history': { done: [], queue: [], pending: [], ...more } });

test('shows recorded downloads', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'MeTube', version: '2026.12.25' });
  const { download } = await plugin.collect();
  expect(download!.find(({ state }) => state === 'failed')).toMatchObject({
    problem: 'Unable to download webpage: HTTP Error 404: Not Found',
  });
});

test.each([
  [
    { percent: 40, speed: 1000, eta: 30 },
    { state: 'running', progress: 40, speed: 1000, timeLeft: 30_000 },
  ],
  [{ status: 'preparing' }, { state: 'running', progress: 0 }],
  [{ status: 'queued' }, { state: 'scheduled' }],
  [{ status: 'pending' }, { state: 'stopped' }],
  [
    { status: 'postprocessing', percent: 100 },
    { state: 'running', note: 'Processing' },
  ],
  [{ download_type: 'audio' }, { type: 'music' }],
])('reads the state of %o', async (more, expected) => {
  await using plugin = await open(lists({ queue: [row(more)] }));
  expect((await plugin.collect()).download).toMatchObject([expected]);
});

test('starts, retries and removes', async () => {
  const finished = row({ url: 'done', status: 'finished', timestamp: Date.now() * 1e6 });
  const failed = row({ url: 'bad', status: 'error', msg: 'ERROR: Private video' });
  await using plugin = await open({
    ...lists({ pending: [row({ url: 'wait', status: undefined })], done: [finished, failed] }),
    'POST /start': '{"status": "ok"}',
    'POST /delete': '{"status": "ok"}',
    'POST /retry': { status: 'ok' },
  });
  expect((await plugin.collect()).download!.find(({ id }) => id === 'bad')).toMatchObject({ problem: 'Private video' });
  await plugin.act('resume', 'wait');
  await plugin.act('retry', 'bad');
  await plugin.act('remove', 'wait', { files: false });
  await plugin.act('remove', 'done', { files: true });
  expect(plugin.changes.map(({ path, body }) => [path, body])).toEqual([
    ['/start', { ids: ['wait'] }],
    ['/retry', { id: 'bad' }],
    ['/delete', { ids: ['wait'], where: 'queue', delete_files: false }],
    ['/delete', { ids: ['done'], where: 'done', delete_files: true }],
  ]);
  plugin.answer('POST /retry', { status: 'error', msg: 'Failed download no longer exists.' });
  await expect(plugin.act('retry', 'bad')).rejects.toThrow('no longer exists');
  plugin.answer('POST /retry', reply(404));
  await expect(plugin.act('retry', 'bad')).rejects.toThrow('This version of MeTube cannot retry');
});

test('works without downloads, and says what is wrong', async () => {
  await using plugin = await open({ ...lists({}), 'GET /version': reply(404) });
  expect((await plugin.collect()).download).toEqual([]);
  expect(await plugin.test()).toMatchObject({ name: 'MeTube' });
  plugin.answer('GET /history', '<html>');
  await expect(plugin.test()).rejects.toThrow('There is no MeTube at this address');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
