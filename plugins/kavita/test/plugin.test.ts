import { fixture, openPlugin, reply, series } from '@labstead/kit/test';
import { expect, test } from 'vitest';

type Row = Record<string, any>;
const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:5000', key: 'test' };
const recorded = await fixture(new URL('fixtures/v0.9.json', import.meta.url));
const open = (answers: Row = {}) => openPlugin(folder, { fields, answers: { ...recorded, ...answers } });
const utc = (ago: number) => new Date(Date.now() - ago).toISOString().replace('Z', '');
const MINUTE = 60_000;

const reading = (more: Row = {}, client: Row = {}) => ({
  ...{ id: 1, username: 'sam', isActive: true, startTimeUtc: utc(20 * MINUTE) },
  activityData: [
    {
      ...{ seriesId: 4, libraryId: 2, seriesName: 'Moss', chapterTitle: 'Volume 2', startPage: 0, endPage: 11 },
      ...{ totalPages: 40, startTimeUtc: utc(20 * MINUTE), endTimeUtc: utc(MINUTE), ...more },
      clientInfo: { clientType: 1, browser: 'Firefox', platform: 5, deviceType: 'Mobile', ...client },
    },
  ],
});

test('connects with the key of an admin only', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ version: '0.9.2', same: expect.any(String) });
  plugin.answer('GET /api/Server/server-info-slim', { kavitaVersion: '0.9.2.0' });
  expect(await plugin.test()).toMatchObject({ version: '0.9.2' });
  plugin.answer('GET /api/Server/server-info-slim', reply(403));
  await expect(plugin.test()).rejects.toThrow('This key belongs to a user without admin rights');
  plugin.answer('GET /api/Server/server-info-slim', reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  for (const other of [reply(404), '<html></html>']) {
    plugin.answer('GET /api/Health', other);
    await expect(plugin.test()).rejects.toThrow('There is no Kavita at this address');
  }
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});

test('shows who reads, and leaves out who stopped', async () => {
  await using plugin = await open({
    'GET /api/Activity/current': [
      reading(),
      { ...reading({ endTimeUtc: utc(11 * MINUTE) }), id: 2 },
      { ...reading(), id: 3, isActive: false },
      { ...reading({ chapterTitle: '', endPage: 40 }, { clientType: 7, platform: 0 }), id: 4 },
    ],
  });
  const { stream } = await plugin.collect('streams');
  expect(stream).toHaveLength(2);
  expect(stream).toMatchObject([
    {
      ...{ id: '1', name: 'Moss', note: 'Volume 2, Page 12 of 40', type: 'book', user: 'sam', screen: 'phone' },
      ...{ device: 'Firefox', link: 'http://192.0.2.10:5000/library/2/series/4' },
    },
    { note: 'Page 40 of 40', device: 'Kobo', screen: 'tablet' },
  ]);
});

test('shows recorded series, files and scans', async () => {
  await using plugin = await open();
  const { stat, folder: shelves, job, issue, event } = await plugin.collect();
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['series', 2],
    ['files', 3],
    ['users', 1],
    ['hours', 0],
  ]);
  expect(shelves).toMatchObject([{ name: 'Comics', type: 'books', size: 205_721, items: 2, path: '/data' }]);
  expect(job).toMatchObject([
    { name: 'Scan Comics', state: 'succeeded', schedule: '0 0 * * *', nextAt: expect.any(Number), took: 20 },
  ]);
  expect(issue).toMatchObject([{ name: '1 failed file', why: 'Files cannot be unpacked: Pepper Example v03.cbz' }]);
  expect(event).toMatchObject([{ name: 'Pepper Example' }, { name: 'Moss Example' }]);
});

test('works with an older version and a server in another time zone', async () => {
  await using plugin = await open({
    'GET /api/Activity/current': reply(404),
    'GET /api/Server/activity': reply(404),
    'GET /api/Users': [{ lastActive: '2026-12-01T14:00:00.1', lastActiveUtc: '2026-12-01T13:00:00.1' }],
    'GET /api/Library/libraries': [{ id: 3, name: 'Manga', lastScanned: '2026-12-01T12:00:00' }],
  });
  const { stream, job } = await plugin.collect('streams', 'jobs');
  expect(stream).toEqual([]);
  expect(job).toMatchObject([{ id: '3', state: 'succeeded', enabled: true, lastAt: Date.UTC(2026, 11, 1, 11) }]);
});

test('scans a library, follows it and says what went wrong', async () => {
  const library = (lastScanned: string) => [{ id: 1, name: 'Comics', lastScanned, folders: ['/data'] }];
  const busy = { running: [{ title: 'Scanning Comics', body: { libraryId: 1, progress: 0.5 } }], recentJobs: [] };
  await using plugin = await open();
  await plugin.collect('jobs');
  plugin.answer('GET /api/Library/libraries', series(library('2027-01-01T10:00:00'), library('2027-01-01T11:00:00')));
  plugin.answer('GET /api/Server/activity', series(busy, {}));
  plugin.answer('POST /api/Library/scan', '');
  await plugin.act('run', 'job:1');
  expect(plugin.changes).toMatchObject([{ path: '/api/Library/scan', query: { libraryId: '1' } }]);

  const now = new Date().toISOString();
  const failed = { startedUtc: now, endedUtc: now, scanSummaries: [{ libraryId: 1, outcome: 4 }] };
  plugin.answer('GET /api/Library/libraries', library('2027-01-01T10:00:00'));
  plugin.answer('GET /api/Server/activity', { recentJobs: [failed] });
  await expect(plugin.act('run', 'job:1')).rejects.toThrow('Folder not found');
  expect((await plugin.collect('jobs')).job).toMatchObject([{ state: 'failed', problem: 'Folder not found' }]);
});

test('works without libraries', async () => {
  await using plugin = await open({
    'GET /api/Library/libraries': [],
    'GET /api/Activity/current': [],
    'GET /api/Server/media-errors': [],
    'POST /api/Series/all-v2?PageNumber=1&PageSize=20': [],
  });
  const found = await plugin.collect();
  expect(found).toMatchObject({ stream: [], job: [], folder: [], issue: [], event: [] });
});
