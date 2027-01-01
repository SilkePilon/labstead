import { fixture, openPlugin, reply, series } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const STATS = 'GET /api/v1/users/me/stats';
const FEEDS = 'GET /api/v1/feeds';
const LINKS = 'GET /api/v1/bookmarks';
const SEARCH = 'GET /api/v1/bookmarks/search';
const recorded = await fixture(new URL('fixtures/v0.json', import.meta.url));
const answers = Object.fromEntries(Object.entries(recorded).map(([key, value]) => [key.split('?')[0]!, value]));
const open = (more = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:3000', key: 'test' },
  });

test('shows recorded counts, broken links and a feed that fails', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '0.36.0' });
  expect((await plugin.collect('counts')).stat!.map(({ id, value }) => [id, value])).toEqual([
    ['open', 3],
    ['all', 3],
    ['archived', 0],
  ]);
  const { issue } = await plugin.collect('issues');
  expect(issue).toMatchObject([{ id: 'feeds', name: '1 feed fails', level: 'look' }]);
  expect((await plugin.collect('broken')).stat!.find(({ id }) => id === 'broken')).toMatchObject({ value: 3 });
});

test('finds links that hang', async () => {
  const at = (ago: number) => new Date(Date.now() - ago * 60_000).toISOString();
  await using plugin = await open({
    [FEEDS]: { feeds: [{ enabled: false, lastFetchedStatus: 'failure' }] },
    [LINKS]: {
      bookmarks: [
        { modifiedAt: at(5), content: { crawlStatus: 'pending' } },
        { modifiedAt: at(120), content: { crawlStatus: 'pending' } },
        { modifiedAt: at(120), taggingStatus: 'pending', content: { type: 'text' } },
        { modifiedAt: at(120), taggingStatus: 'success', content: { crawlStatus: 'success' } },
      ],
      nextCursor: null,
    },
  });
  expect((await plugin.collect('issues')).issue).toMatchObject([{ id: 'stuck', name: '2 links wait', count: 2 }]);
});

test('counts broken links on every page', async () => {
  await using plugin = await open({
    [SEARCH]: series({ bookmarks: [{}, {}], nextCursor: 'next' }, { bookmarks: [{}], nextCursor: null }),
  });
  expect((await plugin.collect('broken')).stat).toMatchObject([{ value: 3 }]);
  expect(plugin.sent.at(-1)).toMatchObject({ query: { cursor: 'next' } });
});

test('works without the search server and with an empty library', async () => {
  await using plugin = await open({
    [SEARCH]: reply(500, 'Internal server error'),
    [STATS]: { numBookmarks: 0, numArchived: 0 },
    [FEEDS]: { feeds: [] },
    [LINKS]: { bookmarks: [], nextCursor: null },
  });
  expect((await plugin.collect('counts')).stat).toMatchObject([{ value: 0 }, { value: 0 }, { value: 0 }]);
  expect((await plugin.collect('issues')).issue).toEqual([]);
  expect((await plugin.collect('broken')).stat!.map(({ id }) => id)).not.toContain('broken');
});

test('says what is wrong', async () => {
  await using plugin = await open({ [STATS]: {} });
  await expect(plugin.test()).rejects.toThrow('There is no Karakeep at this address');
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break(reply(403, 'API key is missing required scope: users:read'));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'denied' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
