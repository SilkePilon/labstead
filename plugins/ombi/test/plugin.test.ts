import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const answers = await fixture(new URL('fixtures/ombi.json', import.meta.url));
const fields = { address: 'http://192.0.2.10:3579', key: 'test' };
const open = (more = {}) => openPlugin(folder, { answers: { ...answers, ...more }, fields });
const list = (name: string) => `GET /api/v2/Requests/${name}/50/0/requestedDate/desc`;

test('shows requests', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Ombi', version: '4.53.10' });
  const { request, stat } = await plugin.collect();
  const byName = Object.fromEntries(request!.map((item) => [item.name, item]));
  expect(byName.Sintel).toMatchObject({ id: 'movie-3', state: 'pending', type: 'movie', cannot: [] });
  expect(byName['Big Buck Bunny']).toMatchObject({ state: 'declined', cannot: ['approve', 'decline'] });
  expect(byName['Pretty Little Liars']).toMatchObject({ type: 'series', note: 'Season 1' });
  expect(stat).toMatchObject([{ id: 'pending' }, { id: 'requests', value: 4 }]);
});

test('approves and declines', async () => {
  const album = { id: 4, title: 'Naturally', artistName: 'Brad Sucks', requestedDate: '2027-01-01T00:00:00Z' };
  await using plugin = await open({
    [list('album')]: { collection: [album], total: 1 },
    'POST /api/v1/Request/movie/approve': { result: true },
    'PUT /api/v1/request/music/deny': { result: true },
  });
  expect((await plugin.collect('requests')).request!.at(-1)).toMatchObject({ type: 'music', note: 'Brad Sucks' });
  await plugin.act('approve', 'movie-3');
  await plugin.act('decline', 'album-4', { reason: 'Already there' });
  expect(plugin.changes).toMatchObject([
    { method: 'POST', path: '/api/v1/Request/movie/approve', body: { id: 3 } },
    { method: 'PUT', path: '/api/v1/request/music/deny', body: { id: 4, reason: 'Already there' } },
  ]);
  plugin.answer('POST /api/v1/Request/movie/approve', { result: false, isError: true, errorMessage: 'Radarr is off' });
  await expect(plugin.act('approve', 'movie-3')).rejects.toThrow('Radarr is off');
});

test('works without requests, and says what is wrong', async () => {
  const none = { collection: null, total: 0 };
  await using plugin = await open({ [list('movie')]: none, [list('tv')]: none, [list('album')]: none });
  expect((await plugin.collect('requests')).request).toEqual([]);
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
  plugin.break(undefined);
  plugin.answer('GET /api/v1/Settings/about', '<html>');
  await expect(plugin.test()).rejects.toThrow('There is no Ombi at this address');
});
