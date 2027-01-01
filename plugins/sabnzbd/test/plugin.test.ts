import { fixture, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { openClient, type Row } from '../../_downloads/test/suite.ts';

const answers = await fixture(new URL('fixtures/sabnzbd.json', import.meta.url));
const fields = { address: 'http://192.0.2.10:8080', key: 'test' };
const QUEUE = 'GET /api?limit=100&mode=queue';
const HISTORY = 'GET /api?limit=20&mode=history';
const open = (more = {}) => openClient('sabnzbd', { ...answers, ...more }, fields);
const queue = (more: Row, ...slots: Row[]) => ({
  [QUEUE]: { queue: { paused: false, kbpersec: '2000', speedlimit: '100', speedlimit_abs: '', slots, ...more } },
  [HISTORY]: { history: { slots: [] } },
});
const slot = (more: Row) => ({
  nzo_id: 'a',
  filename: 'A',
  cat: 'movies',
  mb: '100',
  mbleft: '40',
  status: 'Downloading',
  ...more,
});
const sent = (list: { query?: Record<string, unknown> }[]) => list.map(({ query }) => query);

test('shows recorded downloads and the disk', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'SABnzbd', version: '5.2.1' });
  const { download, folder, volume } = await plugin.collect();
  expect(download!.find(({ state }) => state === 'failed')).toMatchObject({
    name: 'Lost.Film.2024.1080p',
    problem: 'Download failed - Not on your server(s)',
  });
  expect(volume).toHaveLength(1);
  expect(folder).toMatchObject([{ path: '/config/Downloads/complete', volume: 'downloads' }]);
});

test('gives the speed to the download that runs', async () => {
  await using plugin = await open(queue({}, slot({ timeleft: '0:01:00' }), slot({ nzo_id: 'b', status: 'Queued' })));
  expect((await plugin.collect('queue')).download).toMatchObject([
    { id: 'a', state: 'running', progress: 60, speed: 2_048_000, timeLeft: 60_000, type: 'movie' },
    { id: 'b', state: 'scheduled' },
  ]);
  plugin.answer(QUEUE, { queue: { paused: true, slots: [slot({})] } });
  expect((await plugin.collect('queue')).download![0]).toMatchObject({ state: 'stopped' });
});

test('pauses, retries and removes', async () => {
  const answer = { status: true, nzo_ids: [] };
  await using plugin = await open({ ...queue({}, slot({})), 'GET /api': answer });
  await plugin.collect('queue');
  const from = plugin.sent.length;
  await plugin.act('pause', 'a');
  await plugin.act('resumeAll');
  await plugin.act('remove', 'a', { files: true });
  expect(sent(plugin.sent.slice(from))).toEqual([
    { mode: 'queue', name: 'pause', value: 'a' },
    { mode: 'resume' },
    { mode: 'queue', name: 'delete', value: 'a', del_files: 1 },
    { mode: 'history', name: 'delete', value: 'a', del_files: 1 },
  ]);
});

test('puts the old limit back', async () => {
  await using plugin = await open({ ...queue({ speedlimit_abs: '3145728' }), 'GET /api': { status: true } });
  await plugin.act('slow');
  await plugin.act('fast');
  const limits = sent(plugin.sent).filter((query) => query?.name === 'speedlimit');
  expect(limits.map((query) => query?.value)).toEqual(['1221K', '3072K']);
});

test('works without downloads, and says what is wrong', async () => {
  await using plugin = await open(queue({}));
  expect((await plugin.collect('queue')).download).toEqual([]);
  plugin.answer(QUEUE, reply(403, 'API Key Incorrect'));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break(reply(403, 'Access denied - Hostname verification failed'));
  await expect(plugin.test()).rejects.toThrow('host_whitelist');
  plugin.break(reply(200, '<html>'));
  await expect(plugin.test()).rejects.toThrow('There is no SABnzbd at this address');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
