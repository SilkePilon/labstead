import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const admin = await fixture(new URL('fixtures/v13.json', import.meta.url));
const account = await fixture(new URL('fixtures/v13-account.json', import.meta.url));
const open = (answers: typeof admin, more = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10', token: 'test' },
  });
const REPOS = 'GET /api2/repos/?type=mine';

test('shows the recorded server for an admin', async () => {
  await using plugin = await open(admin);
  expect(await plugin.test()).toEqual({ version: '13.0.32' });
  const { stat, folder, quota } = await plugin.collect();
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['files', 1],
    ['storage', 0],
    ['libraries', 2],
    ['users', 2],
    ['devices', 0],
  ]);
  expect(folder).toMatchObject([
    { size: 2_000_000, items: 1, largest: [{ name: 'Documents', size: 2_000_000, items: 1 }] },
  ]);
  expect(quota).toEqual([]);
});

test('shows the recorded own libraries for another account', async () => {
  await using plugin = await open(account);
  expect((await plugin.collect()).stat!.map(({ id, value }) => [id, value])).toEqual([
    ['storage', 0],
    ['libraries', 0],
  ]);
});

test('reads the limit and the largest libraries of an account', async () => {
  const library = (name: string, size: number, type = 'repo') => ({ id: name, name, size, type });
  await using plugin = await open(account, {
    'GET /api2/account/info/': { usage: 9e9, total: 10e9 },
    [REPOS]: [library('Work', 2e9), library('Photos', 7e9), library('Family', 5e9, 'grepo')],
  });
  const { stat, folder, quota } = await plugin.collect();
  expect(stat!.map(({ value }) => value)).toEqual([9, 2]);
  expect(folder![0]).toMatchObject({ size: 9e9, largest: [{ name: 'Photos' }, { name: 'Work' }] });
  expect(quota).toMatchObject([{ used: 90, plan: '10 GB' }]);
});

test('says what is wrong', async () => {
  await using plugin = await open(admin, { 'GET /api2/server-info/': {} });
  await expect(plugin.test()).rejects.toThrow('There is no Seafile at this address');
  plugin.answer('GET /api2/server-info/', '<html>');
  await expect(plugin.test()).rejects.toThrow('There is no Seafile at this address');
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
