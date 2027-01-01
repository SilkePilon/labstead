import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const DRIVES = 'GET /graph/v1.0/drives';
const answers = await fixture(new URL('fixtures/v9.json', import.meta.url));
const open = (more = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'https://192.0.2.10:9200', user: 'admin', token: 'test' },
  });
const drive = (id: string, driveType: string, quota: object | undefined) => ({ id, name: id, driveType, quota });

test('shows recorded spaces', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '9.3.0' });
  const { stat, folder, quota } = await plugin.collect();
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['storage', 0],
    ['spaces', 1],
    ['users', 1],
  ]);
  expect(folder).toMatchObject([
    { size: 27, largest: [{ name: 'Personal space of Admin', size: 27 }, { name: 'Family' }] },
  ]);
  expect(quota).toMatchObject([{ name: 'Family on OpenCloud', used: 0, plan: '1 GB' }]);
});

test('reads limits, and leaves out shares', async () => {
  const value = [
    drive('Shares', 'virtual', undefined),
    drive('Alex', 'personal', { used: 30e9, total: 40e9 }),
    drive('Work', 'project', { used: 50e9, total: 0 }),
    drive('Empty', 'project', {}),
  ];
  await using plugin = await open({ [DRIVES]: { value } });
  const { stat, folder, quota } = await plugin.collect();
  expect(stat!.slice(0, 2).map(({ value }) => value)).toEqual([80, 2]);
  expect(folder![0]!.largest.map(({ name }: { name: string }) => name)).toEqual([
    'Work',
    'Personal space of Alex',
    'Empty',
  ]);
  expect(quota).toMatchObject([{ name: 'Alex on OpenCloud', used: 75 }]);
});

test('works for an account that is no admin, and without spaces', async () => {
  await using plugin = await open({ 'GET /graph/v1.0/users': reply(403), [DRIVES]: { value: null } });
  expect((await plugin.collect()).stat!.map(({ id, value }) => [id, value])).toEqual([
    ['storage', 0],
    ['spaces', 0],
  ]);
});

test('says what is wrong', async () => {
  await using plugin = await open({ 'GET /status.php': { productname: 'Nextcloud' } });
  await expect(plugin.test()).rejects.toThrow('There is no OpenCloud at this address');
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
