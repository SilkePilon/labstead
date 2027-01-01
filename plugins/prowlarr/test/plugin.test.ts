import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const answers = await fixture(new URL('fixtures/prowlarr.json', import.meta.url));
const fields = { address: 'http://192.0.2.10:9696', key: 'test' };
const open = (more = {}) => openPlugin(folder, { answers: { ...answers, ...more }, fields });
const later = new Date(Date.now() + 600_000).toISOString();
const resting = { 'GET /api/v1/indexerstatus': [{ indexerId: 3, disabledTill: later }] };

test('shows indexers with their numbers', async () => {
  await using plugin = await open(resting);
  expect(await plugin.test()).toEqual({ name: 'Prowlarr', version: '3.2.1.5871' });
  const { indexer, stat } = await plugin.collect();
  const byName = Object.fromEntries(indexer!.map((item) => [item.name, item]));
  expect(byName.Open).toMatchObject({ state: 'working', type: 'torrent', cannot: ['enable'] });
  expect(byName.Broken).toMatchObject({ state: 'failing', pausedUntil: Date.parse(later) });
  expect(stat).toMatchObject([{ id: 'indexers', value: 3 }, { id: 'grabs' }]);
});

test('calls an indexer working again after its pause', async () => {
  const before = { indexerId: 3, disabledTill: '2026-01-01T00:00:00Z' };
  await using plugin = await open({ 'GET /api/v1/indexerstatus': [before] });
  const { indexer } = await plugin.collect('indexers');
  expect(indexer!.find(({ id }) => id === '3')).toMatchObject({ name: 'Broken', state: 'working' });
});

test('tests and disables an indexer', async () => {
  const whole = { id: 1, name: 'Open', fields: [{ name: 'apiKey', value: '********' }] };
  await using plugin = await open({
    'GET /api/v1/indexer/1': whole,
    'POST /api/v1/indexer/test': {},
    'PUT /api/v1/indexer/bulk': [],
  });
  await plugin.collect('indexers');
  await plugin.act('test', '1');
  await plugin.act('disable', '1');
  expect(plugin.changes).toMatchObject([
    { path: '/api/v1/indexer/test', body: whole },
    { path: '/api/v1/indexer/bulk', body: { ids: [1], enable: false } },
  ]);
  plugin.answer('POST /api/v1/indexer/test', reply(400, [{ errorMessage: 'Query limit reached' }]));
  await expect(plugin.act('test', '1')).rejects.toMatchObject({ code: 'input' });
});

test.each([
  [[], 'No enabled indexers'],
  [[{ id: 1, isValid: true }], 'All indexers work'],
  [
    [
      { id: 1, isValid: true },
      { id: 3, isValid: false },
    ],
    '1 of 2 failed',
  ],
])('tells the result of all tests', async (results, note) => {
  await using plugin = await open({ 'POST /api/v1/indexer/testall': reply(400, results) });
  expect((await plugin.act('testAll')).notes).toEqual([note]);
});

test('works without indexers, and says what is wrong', async () => {
  await using plugin = await open({
    'GET /api/v1/indexer': [],
    'GET /api/v1/indexerstats': { indexers: null },
    'GET /api/v1/health': [],
  });
  expect((await plugin.collect()).indexer).toEqual([]);
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break(reply(404));
  await expect(plugin.test()).rejects.toThrow(/Check the address and the version/);
  plugin.break(undefined);
  plugin.answer('GET /api/v1/indexer', '<html>');
  await expect(plugin.collect('indexers')).rejects.toMatchObject({ code: 'answer' });
});
