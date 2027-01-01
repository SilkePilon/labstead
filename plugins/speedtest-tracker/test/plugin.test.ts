import { type Answers, fixture, openPlugin, reply, type Sent, series } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10', token: 'test' };
const recorded = await fixture(new URL('fixtures/v1.19.json', import.meta.url));
const invalid = reply(422, { message: 'Validation failed.' });
const run = 'POST /api/v1/speedtests/run';
const list = (status: string, size = 1, page = 1) =>
  `GET /api/v1/results?page[size]=${size}&page[number]=${page}&filter[status]=${status}&sort=-created_at`;
const result = (id: number, status: string, more: object = {}) => ({
  ...{ id, status, ping: 9, download: 100, upload: 10, data: null, created_at: '2027-01-01 10:00:00' },
  ...more,
});
const open = (answers: Answers = {}) =>
  openPlugin(folder, { answers: { ...recorded, [`${run}?server_id=none`]: invalid, ...answers }, fields });

test('shows the newest good test, and that a later one failed', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Speedtest Tracker', cannot: [] });
  const { internet, issue } = await plugin.collect();
  expect(internet).toMatchObject([
    {
      state: 'online',
      latency: 9,
      provider: 'Example Fiber',
      publicIp: '203.0.113.7',
      testDownload: 115_100_000,
      testUpload: 12_010_000,
    },
  ]);
  expect(issue).toMatchObject([{ name: 'Speed test failed', why: expect.stringContaining('Failed to connect') }]);
});

test('forgets an old failure, and works before the first test', async () => {
  await using plugin = await open({
    [list('completed')]: { data: [result(2, 'completed')] },
    [list('failed')]: { data: [result(1, 'failed', { created_at: '2027-01-01 08:00:00' })] },
  });
  expect((await plugin.collect()).issue).toEqual([]);
  await using empty = await open({ [list('completed')]: { data: [] }, [list('failed')]: { data: [] } });
  const { internet } = await empty.collect();
  expect(internet).toMatchObject([{ state: 'online' }]);
  expect(internet![0].testedAt).toBeUndefined();
});

test('knows a token that may only read', async () => {
  await using plugin = await open({
    [`${run}?server_id=none`]: reply(403, { message: 'You do not have permission to run speedtests.' }),
    [run]: reply(403, { message: 'You do not have permission to run speedtests.' }),
  });
  expect(await plugin.test()).toMatchObject({ cannot: ['test'] });
  await plugin.collect();
  await expect(plugin.act('test', 'internet')).rejects.toThrow('may not run speed tests');
});

test('runs a test and waits for its end', async () => {
  await using plugin = await open({
    [run]: { data: result(31, 'waiting') },
    'GET /api/v1/results/31': series({ data: result(31, 'running') }, { data: result(31, 'completed') }),
  });
  await plugin.collect();
  await plugin.act('test', 'internet');
  expect(plugin.changes.map(({ path }: Sent) => path)).toEqual(['/api/v1/speedtests/run']);
});

test.each([
  ['failed', { data: { message: 'No servers defined' } }, 'No servers defined'],
  ['skipped', {}, 'skipped the test'],
])('tells why a test %s', async (status, more, text) => {
  await using plugin = await open({
    [run]: { data: result(31, 'waiting') },
    'GET /api/v1/results/31': { data: result(31, status, more) },
  });
  await plugin.collect();
  await expect(plugin.act('test', 'internet')).rejects.toThrow(text);
});

test('reads older results over several pages', async () => {
  const hour = 3_600_000;
  const start = Date.UTC(2027, 0, 1);
  const many = Array.from({ length: 250 }, (_, index) =>
    result(index, 'completed', {
      download: index,
      created_at: new Date(start - index * hour).toISOString().slice(0, 19).replace('T', ' '),
    }),
  );
  await using plugin = await open({
    [list('completed', 200)]: { data: many.slice(0, 200) },
    [list('completed', 200, 2)]: { data: many.slice(200) },
  });
  const read = (field: string, hours: number) =>
    plugin.call('history.read', {
      item: { id: 'internet', kind: 'internet' },
      field,
      from: start - hours * hour,
      to: start,
      step: hour,
    }) as Promise<[number, number][]>;
  const points = await read('testDownload', 220);
  expect(points).toHaveLength(221);
  expect(points.at(-1)).toEqual([start, 0]);
  const before = plugin.sent.length;
  expect(await read('testUpload', 10)).toHaveLength(11);
  expect(plugin.sent.length - before).toBe(1);
  expect(await read('download', 10)).toEqual([]);
});

test('says what is wrong', async () => {
  await using plugin = await open();
  plugin.break(reply(401, { message: 'Unauthenticated.' }));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break(reply(404));
  await expect(plugin.test()).rejects.toThrow('no API for results');
  plugin.break(reply(200, '<html>'));
  await expect(plugin.test()).rejects.toThrow('There is no Speedtest Tracker');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
