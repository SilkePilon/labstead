import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const answers = await fixture(new URL('fixtures/seerr.json', import.meta.url));
const fields = { address: 'http://192.0.2.10:5055', key: 'test' };
const open = (more = {}) => openPlugin(folder, { answers: { ...answers, ...more }, fields });
const none = { pageInfo: {}, results: [] };

test('shows requests and reported problems with their titles', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ name: 'Seerr', version: '3.5.2' });
  const { request, issue, stat } = await plugin.collect();
  expect(request!.map(({ name }) => name).sort()).toEqual(['Pretty Little Liars', 'Sintel', 'Tears of Steel']);
  expect(request!.find(({ type }) => type === 'series')).toMatchObject({ state: 'pending', note: 'Season 1' });
  expect(issue).toMatchObject([{ name: 'Pretty Little Liars: subtitles problem', level: 'look' }]);
  expect(stat).toMatchObject([{ id: 'pending', value: 3 }, { id: 'requests' }]);
});

test('works with Overseerr', async () => {
  const older = await fixture(new URL('fixtures/overseerr.json', import.meta.url));
  await using plugin = await openPlugin(folder, { answers: older, fields });
  expect(await plugin.test()).toMatchObject({ name: 'Overseerr', version: '1.35.0', cannot: [] });
  expect((await plugin.collect()).request).toMatchObject([
    { name: 'Tears of Steel', state: 'approved' },
    { name: 'Sintel', state: 'declined' },
  ]);
});

test('asks for a title once', async () => {
  await using plugin = await open();
  await plugin.collect('requests');
  const before = plugin.sent.filter(({ path }) => /\/(movie|tv)\//.test(path ?? '')).length;
  await plugin.collect('requests');
  expect(plugin.sent.filter(({ path }) => /\/(movie|tv)\//.test(path ?? ''))).toHaveLength(before);
});

test('answers a request and adds a failed one again', async () => {
  const media = { mediaType: 'movie', tmdbId: 9, status: 3, status4k: 1 };
  const failed = { id: 7, status: 4, is4k: true, createdAt: '2027-01-01T00:00:00.000Z', media, seasons: [] };
  await using plugin = await open({
    'GET /api/v1/request?filter=all&skip=0&sort=added&take=20': { results: [failed] },
    'GET /api/v1/movie/9': reply(404),
    'POST /api/v1/request/1/approve': {},
    'POST /api/v1/request/2/decline': {},
    'POST /api/v1/request/7/retry': {},
    'POST /api/v1/issue/1/resolved': {},
  });
  const { request } = await plugin.collect('requests', 'issues');
  expect(request!.find(({ id }) => id === '7')).toMatchObject({
    name: 'Unknown title',
    state: 'approved',
    note: 'Not added to the library manager, 4K',
    cannot: ['approve', 'decline'],
  });
  await plugin.act('approve', '1');
  await plugin.act('decline', '2', { reason: 'No' });
  await plugin.act('retry', '7');
  await plugin.act('resolve', '1');
  expect(plugin.changes.map(({ path }) => path)).toEqual([
    '/api/v1/request/1/approve',
    '/api/v1/request/2/decline',
    '/api/v1/request/7/retry',
    '/api/v1/issue/1/resolved',
  ]);
});

test('says what the key may not do', async () => {
  await using plugin = await open({ 'GET /api/v1/auth/me': { id: 2, permissions: 32 } });
  expect(await plugin.test()).toMatchObject({ cannot: expect.arrayContaining(['approve', 'decline']) });
});

test('works without requests, and says what is wrong', async () => {
  await using plugin = await open({
    'GET /api/v1/request?filter=all&skip=0&sort=added&take=20': none,
    'GET /api/v1/request?filter=pending&skip=0&sort=added&take=50': none,
    'GET /api/v1/issue': none,
  });
  expect(await plugin.collect('requests', 'issues')).toMatchObject({ request: [], issue: [] });
  plugin.answer('GET /api/v1/auth/me', reply(403));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.answer('GET /api/v1/settings/public', { initialized: false });
  await expect(plugin.test()).rejects.toThrow('Finish the setup of Seerr in the browser first');
  plugin.answer('GET /api/v1/status', '<html>');
  await expect(plugin.test()).rejects.toThrow('There is no Seerr at this address');
  plugin.break('refused');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'refused' });
});
