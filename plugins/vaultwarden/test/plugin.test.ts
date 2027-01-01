import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const answers = await fixture(new URL('fixtures/v1.json', import.meta.url));
const address = 'http://192.0.2.10:8222';
const open = (more = {}, fields: Record<string, string> = { address, token: 'test' }) =>
  openPlugin(new URL('..', import.meta.url), { answers: { ...answers, ...more }, fields });
const user = (more = {}) => ({
  _status: 0,
  userEnabled: true,
  twoFactorEnabled: true,
  lastActive: new Date().toISOString().replace('T', ' ').replace(/\..*$/, ' +00:00'),
  ...more,
});

test('shows the recorded state and users', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '1.37.5' });
  const { app, stat } = await plugin.collect();
  expect(app).toMatchObject([{ state: 'running', version: '1.37.5', addresses: ['192.0.2.10:8222'] }]);
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['users', 0],
    ['unsafe', 0],
    ['active', 0],
  ]);
  expect(plugin.sent.filter(({ method }) => method === 'POST')).toHaveLength(1);
});

test('counts users without invited and disabled ones', async () => {
  const old = '2024-05-01 10:00:00 +00:00';
  await using plugin = await open({
    'GET /admin/users': [
      user(),
      user({ twoFactorEnabled: false }),
      user({ lastActive: old }),
      user({ lastActive: null }),
      user({ userEnabled: false }),
      user({ _status: 1 }),
    ],
  });
  const { stat } = await plugin.collect('users');
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['users', 4],
    ['unsafe', 1],
    ['active', 2],
  ]);
});

test('works without a token', async () => {
  await using plugin = await open({}, { address });
  expect(await plugin.test()).toEqual({ version: '1.37.5' });
  expect((await plugin.collect('state')).app).toMatchObject([{ state: 'running' }]);
});

test('shows when it is down', async () => {
  await using plugin = await open();
  plugin.break('refused');
  expect((await plugin.collect('state')).app).toMatchObject([{ state: 'down', problem: expect.any(String) }]);
});

test.each([
  [401, 'The admin token is wrong'],
  [404, 'The admin page of Vaultwarden is off'],
])('explains the answer %i to the token', async (status, text) => {
  await using plugin = await open({ 'POST /admin': reply(status) });
  await expect(plugin.test()).rejects.toThrow(text);
});

test('stays connected after too many sign-ins', async () => {
  await using plugin = await open({ 'POST /admin': reply(429) });
  expect(await plugin.test()).toEqual({ version: '1.37.5' });
  await expect(plugin.collect('users')).rejects.toThrow('Vaultwarden allows 3 sign-ins in 5 minutes');
});

test('refuses another program', async () => {
  await using plugin = await open({ 'GET /api/config': { server: null } });
  await expect(plugin.test()).rejects.toThrow('There is no Vaultwarden at this address');
});
