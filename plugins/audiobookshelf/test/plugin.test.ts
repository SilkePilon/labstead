import { fixture, openPlugin, reply, series } from '@labstead/kit/test';
import { expect, test } from 'vitest';

type Row = Record<string, any>;
const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:13378', key: 'test' };
const recorded = await fixture(new URL('fixtures/v3.json', import.meta.url));
const open = (answers: Row = {}) => openPlugin(folder, { fields, answers: { ...recorded, ...answers } });
const online = (...openSessions: Row[]) => ({ 'GET /api/users/online': { usersOnline: [], openSessions } });
const session = (more: Row = {}) => ({
  ...{ id: 's', userId: 'nobody', libraryItemId: 'i', mediaType: 'book', displayTitle: 'Moss', displayAuthor: 'Aune' },
  ...{ duration: 900, currentTime: 42, playMethod: 0, updatedAt: Date.now(), deviceInfo: { clientName: 'Abs iOS' } },
  ...more,
});
const libraries = { libraries: [{ id: 'l', name: 'Books', mediaType: 'book', lastScan: 1_798_788_615_153 }] };

test('connects', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ version: '3.0.1' });
});

test('says what is wrong with the connection', async () => {
  await using plugin = await open({ 'GET /api/users/online': reply(403) });
  await expect(plugin.test()).rejects.toThrow('This key belongs to a user without admin rights');
  plugin.answer('GET /api/users/online', reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  for (const other of [reply(404), '<html></html>', { app: 'other' }]) {
    plugin.answer('GET /status', other);
    await expect(plugin.test()).rejects.toThrow('There is no Audiobookshelf at this address');
  }
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});

test('shows recorded books, hours and missing files', async () => {
  await using plugin = await open();
  const { stat, folder: shelves, issue, job, event } = await plugin.collect();
  expect(Object.fromEntries(stat!.map(({ id, value }) => [id, value]))).toEqual({
    ...{ books: 3, authors: 3, users: 1 },
    listened: expect.any(Number),
  });
  expect(shelves).toMatchObject([
    { name: 'Audiobooks', type: 'books', size: 7_200_715, items: 1, path: '/media/books' },
    { name: 'More books', items: 2 },
  ]);
  expect(issue).toMatchObject([
    { name: '1 missing book in More books', count: 1, level: 'look', since: expect.any(Number) },
  ]);
  expect(job).toMatchObject([{ name: 'Scan Audiobooks', state: 'succeeded' }, { state: 'succeeded' }]);
  expect(event).toHaveLength(3);
});

test('shows who listens, and leaves out what ended', async () => {
  await using plugin = await open(
    online(
      session(),
      session({ id: 'old', updatedAt: Date.now() - 10 * 60_000 }),
      session({ id: 'pod', mediaType: 'podcast', playMethod: 2 }),
    ),
  );
  const { stream } = await plugin.collect('streams');
  expect(stream).toMatchObject([
    { id: 's', name: 'Moss', note: 'Aune', type: 'audiobook', method: 'direct', position: 42_000, length: 900_000 },
    { id: 'pod', type: 'other', method: 'transcoding' },
  ]);
});

test('adds up the hours of the last 30 days', async () => {
  const one = (days: number) => ({ timeListening: 3600, updatedAt: Date.now() - days * 86_400_000 });
  await using plugin = await open({
    'GET /api/sessions?desc=1&itemsPerPage=200&page=0&sort=updatedAt': {
      sessions: [one(1), { ...one(2), timeListening: 1800 }, one(40)],
    },
  });
  expect((await plugin.collect('listened')).stat).toMatchObject([{ value: 1.5, unit: 'hours' }]);
});

test('scans a library and says what went wrong', async () => {
  const scan = (more: Row) => ({ tasks: [{ action: 'library-scan', data: { libraryId: 'l' }, ...more }] });
  await using plugin = await open({
    'GET /api/libraries': libraries,
    'GET /api/tasks': series({ tasks: [] }, scan({ isFinished: false }), scan({ isFinished: true })),
    'POST /api/libraries/l/scan': 'OK',
  });
  expect((await plugin.collect('jobs')).job).toMatchObject([{ id: 'l', name: 'Scan Books', enabled: true }]);
  await plugin.act('run', 'job:l');
  expect(plugin.changes.map(({ path }) => path)).toEqual(['/api/libraries/l/scan']);
  plugin.answer('GET /api/tasks', scan({ isFinished: true, isFailed: true, error: 'Folder not found' }));
  await expect(plugin.act('run', 'job:l')).rejects.toThrow('Folder not found');
});

test('works without libraries and sessions', async () => {
  await using plugin = await open({ ...online(), 'GET /api/libraries': { libraries: [] } });
  const found = await plugin.collect('streams', 'jobs', 'counts', 'broken', 'library', 'added');
  expect(found).toMatchObject({ stream: [], job: [], issue: [], folder: [], event: [] });
});
