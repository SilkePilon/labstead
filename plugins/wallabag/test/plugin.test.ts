import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const INFO = 'GET /api/info';
const TOKEN = 'POST /oauth/v2/token';
const answers = await fixture(new URL('fixtures/v2.json', import.meta.url));
const open = (more = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:8080', client: '1_a', secret: 'b', user: 'alex', password: 'test' },
  });

test('shows recorded counts, without a filter that old versions ignore', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '2.6.19' });
  const { stat } = await plugin.collect();
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['unread', 3],
    ['archived', 0],
  ]);
});

test('counts articles that were not loaded from version 2.7', async () => {
  await using plugin = await open({
    [INFO]: { appname: 'wallabag', version: '2.7.0' },
    'GET /api/entries.json?detail=metadata&notParsed=1&perPage=1': { total: 2 },
  });
  expect((await plugin.collect()).stat!.at(-1)).toMatchObject({ id: 'broken', value: 2 });
});

test('works without articles', async () => {
  await using plugin = await openPlugin(new URL('..', import.meta.url), {
    answers: { [INFO]: { version: '2.6.19' }, 'GET /api/entries.json': { total: 0 } },
    fields: { address: 'http://192.0.2.10:8080', client: '1_a', secret: 'b', user: 'alex', password: 'test' },
  });
  expect((await plugin.collect()).stat).toMatchObject([{ value: 0 }, { value: 0 }]);
});

test('signs in and says what is wrong with the keys', async () => {
  await using plugin = await open();
  expect(await plugin.call('connect.session')).toEqual({
    headers: { Authorization: expect.stringMatching(/^Bearer .+/) },
    ttl: '50m',
  });
  expect(plugin.changes).toMatchObject([{ body: { grant_type: 'password', client_id: '1_a', username: 'alex' } }]);
  plugin.answer(TOKEN, reply(400, '{"error":"invalid_client"}'));
  await expect(plugin.call('connect.session')).rejects.toThrow('The client ID or client secret is wrong');
  plugin.answer(TOKEN, reply(400, '{"error":"invalid_grant"}'));
  await expect(plugin.call('connect.session')).rejects.toMatchObject({ code: 'login' });
  plugin.answer(TOKEN, '<html></html>');
  await expect(plugin.call('connect.session')).rejects.toThrow('There is no wallabag at this address');
});

test('says what is wrong', async () => {
  await using plugin = await open({ [INFO]: {} });
  await expect(plugin.test()).rejects.toThrow('There is no wallabag at this address');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
