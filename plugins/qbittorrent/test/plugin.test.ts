import { chunks, fixture, reply, series } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { HOUR, handledBy, openClient, type Row } from '../../_downloads/test/suite.ts';

const answers = await fixture(new URL('fixtures/qbittorrent.json', import.meta.url));
const fields = { address: 'http://192.0.2.10:8080', password: 'test' };
const open = (more = {}, options = {}) => openClient('qbittorrent', { ...answers, ...more }, fields, options);
const row = (more: Row) => ({ hash: 'a1', name: 'A', progress: 0.25, size: 1000, added_on: 1_798_000_000, ...more });
const list = 'GET /api/v2/torrents/info';
const lists = (...rows: Row[]) => ({
  [`${list}?limit=100&sort=progress`]: rows,
  [`${list}?filter=completed&limit=20&reverse=true&sort=completion_on`]: [],
});

test('shows recorded torrents and free space', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'qBittorrent', version: '5.3.2' });
  const { download, folder, stat } = await plugin.collect();
  expect(download!.find(({ name }) => name.startsWith('Cosmos'))).toMatchObject({
    state: 'running',
    type: 'movie',
    problem: 'No seeders',
  });
  expect(folder).toMatchObject([{ type: 'downloads', path: '/downloads' }]);
  expect(stat!.map(({ id }) => id)).toEqual(['ratio', 'free']);
});

test.each([
  ['downloading', { state: 'running', speed: 500, timeLeft: 90_000 }],
  ['forcedDL', { state: 'running' }],
  ['queuedDL', { state: 'scheduled' }],
  ['stoppedDL', { state: 'stopped' }],
  ['pausedDL', { state: 'stopped' }],
  ['missingFiles', { state: 'failed', problem: 'Files missing' }],
  ['error', { state: 'failed' }],
])('reads the state %s', async (state, expected) => {
  await using plugin = await open(lists(row({ state, dlspeed: 500, eta: 90 })));
  expect((await plugin.collect('queue')).download).toMatchObject([expected]);
});

test('hides what finished long ago', async () => {
  const done = (hash: string, hours: number) =>
    row({
      hash,
      state: 'uploading',
      progress: 1,
      ratio: 1.5,
      completion_on: Math.round((Date.now() - hours * HOUR) / 1000),
    });
  await using plugin = await open(lists(done('new', 2), done('old', 48)));
  expect((await plugin.collect('queue')).download).toMatchObject([
    { id: 'new', state: 'succeeded', note: 'Ratio 1.50' },
  ]);
});

test('leaves a download to the library manager that has a problem with it', async () => {
  await using helped = await open(lists(row({ state: 'downloading' })), { seen: handledBy('A1', 'Not imported') });
  expect((await helped.collect('queue')).download!).toEqual([]);
  await using fine = await open(lists(row({ state: 'downloading' })), { seen: handledBy('A1') });
  expect((await fine.collect('queue')).download!).toMatchObject([{ id: 'a1' }]);
});

test('pauses, resumes and removes, also in version 4', async () => {
  await using plugin = await open({
    ...lists(row({ state: 'downloading' })),
    'POST /api/v2/torrents/stop': reply(404),
    'POST /api/v2/torrents/pause': '',
    'POST /api/v2/torrents/start': '',
    'POST /api/v2/torrents/delete': '',
  });
  await plugin.collect('queue');
  await plugin.act('pause', 'a1');
  await plugin.act('resumeAll');
  await plugin.act('remove', 'a1', { files: true });
  expect(plugin.changes).toMatchObject([
    { path: '/api/v2/torrents/stop', body: { hashes: 'a1' } },
    { path: '/api/v2/torrents/pause', body: { hashes: 'a1' } },
    { path: '/api/v2/torrents/start', body: { hashes: 'all' } },
    { path: '/api/v2/torrents/delete', body: { hashes: 'a1', deleteFiles: 'true' } },
  ]);
});

test('slows down only when it is not slow yet, and sets limits', async () => {
  await using plugin = await open({
    'GET /api/v2/transfer/speedLimitsMode': series(0, 1),
    'POST /api/v2/transfer/toggleSpeedLimitsMode': '',
    'POST /api/v2/transfer/setDownloadLimit': '',
    'POST /api/v2/transfer/setUploadLimit': '',
  });
  await plugin.act('slow');
  await plugin.act('slow');
  await plugin.act('limit', undefined, { download: 5_000_000 });
  expect(plugin.changes.map(({ path, body }) => [path!.split('/').at(-1), body])).toEqual([
    ['toggleSpeedLimitsMode', {}],
    ['setDownloadLimit', { limit: '5000000' }],
    ['setUploadLimit', { limit: '0' }],
  ]);
});

test('reads the free space without the long list behind it', async () => {
  const text = `{"rid":1,"server_state":{"free_space_on_disk":5000000000,"global_ratio":"2.5","dl_rate_limit":1250000},"torrents":{"`;
  await using plugin = await open({ 'GET /api/v2/sync/maindata': chunks(text.slice(0, 40), text.slice(40), 'never') });
  expect((await plugin.collect('space')).stat).toMatchObject([
    { id: 'ratio', value: 2.5 },
    { id: 'free', value: 5 },
    { id: 'limit', value: 1.25 },
  ]);
});

test('signs in, with another port in front of it too', async () => {
  await using plugin = await open({
    'GET /api/v2/app/version': series(reply(401), reply(403)),
    'POST /api/v2/auth/login': 'Ok.',
  });
  const session = await plugin.call('connect.session');
  expect(session).toEqual({ headers: { Host: 'localhost:8080' } });
  expect(plugin.changes).toMatchObject([{ path: '/api/v2/auth/login', headers: { Host: 'localhost:8080' } }]);
});

test('works without torrents, and says what is wrong', async () => {
  await using plugin = await open(lists());
  expect((await plugin.collect('queue')).download).toEqual([]);
  plugin.answer('GET /api/v2/app/version', reply(403));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.answer('GET /api/v2/app/version', reply(404));
  await expect(plugin.test()).rejects.toThrow('Version 4.1 or later is needed');
  plugin.answer('GET /api/v2/app/version', '<html>');
  await expect(plugin.test()).rejects.toThrow('There is no qBittorrent at this address');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
