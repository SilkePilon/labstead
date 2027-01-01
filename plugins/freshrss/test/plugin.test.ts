import { fault, fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const LOGIN = 'POST /api/greader.php/accounts/ClientLogin';
const ACTUALIZE = 'GET /i/';
const COUNTS = 'GET /api/greader.php/reader/api/0/unread-count?output=json';
const answers = await fixture(new URL('fixtures/v1.json', import.meta.url));
const open = (more = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:8087', user: 'alex', password: 'test', refresh: 'refresh' },
  });

test('shows recorded counts', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ cannot: [] });
  const { stat, job } = await plugin.collect();
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['unread', 6],
    ['feeds', 3],
  ]);
  expect(job).toMatchObject([{ id: 'refresh', state: 'scheduled' }]);
});

test('signs in', async () => {
  await using plugin = await open();
  expect(await plugin.call('connect.session')).toMatchObject({
    headers: { Authorization: expect.stringMatching(/^GoogleLogin auth=alex\//) },
  });
  expect(plugin.changes).toMatchObject([{ body: { Email: 'alex' } }]);
});

test('works without a refresh token and without feeds', async () => {
  await using plugin = await open({ [COUNTS]: { max: 0, unreadcounts: [] } });
  for (const key of Object.keys(answers)) if (key.startsWith(ACTUALIZE)) plugin.answer(key, fault('input'));
  expect(await plugin.test()).toEqual({ cannot: ['run'] });
  const { stat, job } = await plugin.collect();
  expect(stat).toMatchObject([{ value: 0 }, { value: 0 }]);
  expect(job).toEqual([]);
});

test('refreshes feeds', async () => {
  await using plugin = await open({ [ACTUALIZE]: 'OK' });
  await plugin.collect('jobs');
  await plugin.act('run', 'refresh');
  expect(plugin.sent.filter(({ path }) => path === '/i/').map(({ query }) => query)).toMatchObject([
    { a: 'actualize', id: -1 },
    { a: 'actualize', maxFeeds: 1000, user: 'alex' },
  ]);
  expect((await plugin.collect('jobs')).job).toMatchObject([{ state: 'succeeded', lastAt: expect.any(Number) }]);
});

test('says what is wrong', async () => {
  await using plugin = await open({ [LOGIN]: reply(401, 'Unauthorized!') });
  await expect(plugin.call('connect.session')).rejects.toMatchObject({ code: 'login' });
  plugin.answer(LOGIN, reply(503, 'Service Unavailable!'));
  await expect(plugin.call('connect.session')).rejects.toThrow('API access is off in FreshRSS');
  plugin.answer(LOGIN, '<html></html>');
  await expect(plugin.call('connect.session')).rejects.toThrow('There is no FreshRSS at this address');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
