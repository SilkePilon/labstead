import { type Answers, fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:8080', realm: 'home', client: 'labstead', secret: 'test' };
const recorded = await fixture(new URL('fixtures/v26.json', import.meta.url));
const open = (answers: Answers = {}) => openPlugin(folder, { answers: { ...recorded, ...answers }, fields });
const realm = '/admin/realms/home';
const TOKEN = 'POST /realms/home/protocol/openid-connect/token';
const event = (id: string, type: string, time: number) => ({
  id,
  time,
  type,
  clientId: 'photos',
  ipAddress: '192.0.2.7',
  details: { username: 'sam' },
});

test('shows sign-ins, users without two-step login and protected addresses', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ cannot: ['disableUser', 'enableUser'] });
  const { signIn } = await plugin.collect('state');
  expect(signIn).toMatchObject([{ id: 'keycloak', state: 'running', signIns: 3, failures: 2 }]);
  expect(signIn![0].failed![0]).toMatchObject({ app: 'photos' });
  const { signIn: people } = await plugin.collect('people');
  expect(people).toMatchObject([{ users: 2, unsafe: 2 }]);
  expect(await plugin.call('collect.apps.run')).toMatchObject({
    signIn: { apps: 1 },
    route: [{ host: 'photos.home.example', protection: 'single' }],
  });
});

test('knows codes, passkeys and accounts of programs', async () => {
  const users = [
    { id: 'a', username: 'alex', totp: true },
    { id: 'b', username: 'robin', totp: false },
    { id: 'c', username: 'sam', totp: false },
    { id: 'd', username: 'service-account-photos', totp: false },
  ];
  await using plugin = await openPlugin(folder, {
    answers: {
      [TOKEN]: { access_token: 'test', expires_in: 300 },
      [`GET ${realm}/events/config`]: { eventsEnabled: false },
      [`GET ${realm}/users`]: users,
      [`GET ${realm}/users/b/credentials`]: [{ type: 'password' }, { type: 'webauthn' }],
      [`GET ${realm}/users/c/credentials`]: [{ type: 'password' }],
    },
    fields,
  });
  await plugin.collect('state');
  expect((await plugin.collect('people')).signIn).toMatchObject([{ users: 3, unsafe: 1, unsafeUsers: ['sam'] }]);
});

test('says that events are not saved', async () => {
  await using plugin = await open({ [`GET ${realm}/events/config`]: { eventsEnabled: false } });
  expect((await plugin.test())?.about).toContain('Save events');
  const { signIn } = await plugin.collect('state');
  expect(signIn![0].signIns).toBeUndefined();
});

test('counts on after old events are gone, and knows the past', async () => {
  const hour = 3_600_000;
  const first = Date.now() - 5 * hour;
  await using plugin = await openPlugin(folder, {
    answers: {
      [TOKEN]: { access_token: 'test', expires_in: 300 },
      [`GET ${realm}/events/config`]: { eventsEnabled: true },
      [`GET ${realm}/events`]: [event('b', 'LOGIN', first + hour), event('a', 'LOGIN', first)],
    },
    fields,
  });
  expect((await plugin.collect('state')).signIn).toMatchObject([{ signIns: 2, failures: 0 }]);
  const points = await plugin.call('history.read', { item: { id: 'keycloak' }, field: 'signIns' });
  expect((points as [number, number][]).map(([, value]) => value)).toEqual([0, 1, 1, 2]);
  plugin.answer(`GET ${realm}/events`, [event('c', 'LOGIN_ERROR', first + 2 * hour)]);
  expect((await plugin.collect('state')).signIn).toMatchObject([{ signIns: 2, failures: 1 }]);
});

test('disables and enables a user', async () => {
  await using plugin = await open({
    [`GET ${realm}/users?exact=true&username=sam`]: [{ id: 'c', username: 'sam' }],
    [`GET ${realm}/users?exact=true&username=nobody`]: [],
    [`PUT ${realm}/users/c`]: '',
  });
  await plugin.collect('state');
  await plugin.act('disableUser', 'keycloak', { user: 'sam' });
  await plugin.act('enableUser', 'keycloak', { user: 'sam' });
  const puts = plugin.changes.filter(({ method }) => method === 'PUT');
  expect(puts.map(({ body }) => body)).toEqual([{ enabled: false }, { enabled: true }]);
  await expect(plugin.act('disableUser', 'keycloak', { user: 'nobody' })).rejects.toThrow('There is no user nobody');
});

test('says what is wrong with the client', async () => {
  await using plugin = await open({ [TOKEN]: reply(401, { error: 'unauthorized_client' }) });
  await expect(plugin.call('connect.session')).rejects.toMatchObject({
    code: 'login',
    message: 'The client ID or client secret is wrong',
  });
  plugin.answer(TOKEN, reply(404, { error: 'Realm does not exist' }));
  await expect(plugin.call('connect.session')).rejects.toThrow('There is no realm home');
  plugin.answer(TOKEN, { access_token: 'test', expires_in: 300 });
  expect(await plugin.call('connect.session')).toMatchObject({
    headers: { Authorization: 'Bearer test' },
    ttl: '280s',
  });
  plugin.answer(`GET ${realm}/events/config`, reply(401));
  await expect(plugin.test()).rejects.toThrow('kc-admin-api');
});
