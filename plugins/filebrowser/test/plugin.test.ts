import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const answers = await fixture(new URL('fixtures/v2.json', import.meta.url));
const open = (more = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:8080', user: 'alex', password: 'test' },
  });

test('shows recorded numbers', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '2.63.23' });
  expect(await plugin.call('connect.session')).toMatchObject({ headers: { 'X-Auth': expect.any(String) } });
  const { stat } = await plugin.collect();
  expect(stat!.map(({ id }) => id)).toEqual(['free', 'shares', 'users']);
});

test('counts for an administrator and for a small account', async () => {
  await using plugin = await open({
    'GET /api/usage/': { total: 4e12, used: 1e12 },
    'GET /api/users': [{}, {}],
    'GET /api/shares': [{}, {}, {}],
  });
  const values = async () => (await plugin.collect()).stat!.map(({ id, value }) => [id, value]);
  expect(await values()).toEqual([
    ['free', 3000],
    ['shares', 3],
    ['users', 2],
  ]);
  plugin.answer('GET /api/users', reply(403));
  plugin.answer('GET /api/shares', reply(403));
  expect(await values()).toEqual([['free', 3000]]);
});

test('says what is wrong', async () => {
  await using plugin = await open({ 'POST /api/login': reply(403) });
  await expect(plugin.call('connect.session')).rejects.toThrow('The user name or password is wrong');
  plugin.answer('GET /api/usage/', '<html>');
  await expect(plugin.collect()).rejects.toThrow();
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
