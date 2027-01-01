import { chunks, fixture, openPlugin, reply, series } from '@labstead/kit/test';
import { expect, test } from 'vitest';

type Row = Record<string, any>;
const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:25600', key: 'test' };
const recorded = await fixture(new URL('fixtures/v1.json', import.meta.url));
const LIBRARY = (recorded['GET /api/v1/libraries'] as unknown as Row[])[0]!.id as string;
const open = (answers: Row = {}) => openPlugin(folder, { fields, answers: { ...recorded, ...answers } });
const ended = (value: number) => ({ measurements: [{ statistic: 'COUNT', value }] });
const ENDED = 'GET /actuator/metrics/komga.tasks.execution?tag=type%3AScanLibrary';
const tasks = (countByType: Row) => ({ event: 'TaskQueueStatus', data: JSON.stringify({ count: 1, countByType }) });

test('connects with the key of an administrator only', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ version: '1.30.3' });
  plugin.answer('GET /api/v2/users/me', { roles: ['USER'] });
  await expect(plugin.test()).rejects.toThrow('This key belongs to a user without admin rights');
  plugin.answer('GET /api/v2/users/me', reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  for (const other of [reply(404), '<html></html>']) {
    plugin.answer('GET /api/v1/claim', other);
    await expect(plugin.test()).rejects.toThrow('There is no Komga at this address');
  }
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});

test('shows recorded libraries, failed and missing books', async () => {
  await using plugin = await open();
  const { stat, job, issue, event, folder: shelves } = await plugin.collect();
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['series', 2],
    ['books', 4],
    ['users', 1],
  ]);
  expect(job).toMatchObject([
    { id: LIBRARY, name: 'Scan Comics', state: 'scheduled', enabled: true, every: 86_400_000 },
    { id: 'tasks', state: 'succeeded', waiting: 0, cannot: ['run'] },
  ]);
  expect(issue).toMatchObject([
    { id: 'failed', name: '1 failed book', why: 'Files cannot be read: Pepper Example v03', level: 'look' },
    { id: 'missing', name: '1 missing book', why: 'Files not found: Pepper Example v02' },
  ]);
  expect(event).toMatchObject([{ name: 'Moss Example v01' }, { name: 'Pepper Example, 3 books' }]);
  expect(shelves).toMatchObject([{ name: 'Comics', type: 'books', size: 308_577, items: 4, path: '/data' }]);
  expect(shelves![0]!.largest).toHaveLength(4);
});

test('adds the rest of a large library as one row', async () => {
  const size = { measurements: [{ statistic: 'VALUE', value: 5000 }] };
  await using plugin = await open({
    [`GET /actuator/metrics/komga.books.filesize?tag=library%3A${LIBRARY}`]: size,
    [`GET /api/v1/books?library_id=${LIBRARY}&size=100&sort=fileSize%2Cdesc`]: {
      content: [{ name: 'Moss 1', sizeBytes: 2000 }],
      totalElements: 12_000,
    },
  });
  const { folder: shelves } = await plugin.collect('library');
  expect(shelves).toMatchObject([
    { size: 5000, items: 12_000, largest: [{ name: 'Moss 1' }, { name: '11999 more', size: 3000, items: 11_999 }] },
  ]);
});

test('follows the tasks that wait', async () => {
  await using plugin = await open({
    'GET /sse/v1/events': chunks(tasks({ ScanLibrary: 1, AnalyzeBook: 7 }), { event: 'BookChanged', data: '{}' }),
  });
  await plugin.call('watch');
  expect((await plugin.collect('jobs')).job).toMatchObject([
    { state: 'running', cannot: ['run'] },
    { id: 'tasks', state: 'running', waiting: 8 },
  ]);
});

test('says when a folder is gone', async () => {
  const library = { id: 'l', name: 'Comics', root: '/data', scanInterval: 'DISABLED', unavailable: true };
  await using plugin = await open({
    'GET /api/v1/libraries': [library],
    'POST /api/v1/books/list?size=3': { content: [], totalElements: 0 },
  });
  const { job, issue } = await plugin.collect('jobs', 'broken');
  expect(job![0]).toMatchObject({ state: 'failed', enabled: false, problem: 'Folder not found' });
  expect(issue).toMatchObject([{ name: 'Folder of Comics not found', level: 'bad', why: '/data' }]);
});

test('scans a library and waits for the end', async () => {
  await using plugin = await open({
    [ENDED]: series(reply(404), reply(404), ended(1)),
    [`POST /api/v1/libraries/${LIBRARY}/scan`]: reply(202),
  });
  await plugin.collect('jobs', 'library');
  await plugin.act('run', `job:${LIBRARY}`);
  expect(plugin.changes.map(({ path }) => path)).toEqual([`/api/v1/libraries/${LIBRARY}/scan`]);
  plugin.answer(`POST /api/v1/libraries/${LIBRARY}/scan`, reply(403));
  await expect(plugin.act('scan', `folder:${LIBRARY}`)).rejects.toMatchObject({ code: 'denied' });
});
