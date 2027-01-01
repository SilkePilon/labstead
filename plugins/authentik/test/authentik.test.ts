import { type Answers, fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:9000', token: 'test' };
const recorded = await fixture(new URL('fixtures/v2026.json', import.meta.url));
const open = (answers: Answers = {}) => openPlugin(folder, { answers: { ...recorded, ...answers }, fields });
const pageOf = (results: unknown[]) => ({ pagination: { next: 0, count: results.length }, results });
const events = 'GET /api/v3/events/events/?actions=login&actions=login_failed&ordering=-created&page=1&page_size=100';
const event = (pk: string, action: string, created: string, name = 'alex') => ({
  pk,
  action,
  created,
  client_ip: '::ffff:192.0.2.7',
  user: { username: name },
  context: { username: name },
});

test('shows sign-ins, users without two-step login, parts and protected addresses', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ version: '2026.11.1', cannot: ['disableUser', 'enableUser'] });
  const { signIn } = await plugin.collect('state');
  expect(signIn).toMatchObject([
    { id: 'authentik', state: 'degraded', problem: 'Garage is offline', signIns: 3, failures: 2, version: '2026.11.1' },
  ]);
  expect(signIn![0].failed).toHaveLength(2);
  expect(signIn![0].failed![0]!.address).toBe('192.0.2.1');
  const { signIn: people } = await plugin.collect('people');
  expect(people![0].unsafe).toBe(people![0].users! - 1);
  expect((await plugin.collect('apps')).signIn).toMatchObject([{ apps: 2 }]);
  expect(await plugin.call('collect.apps.run')).toMatchObject({
    route: [
      { host: 'notes.home.example', protection: 'single' },
      { host: 'photos.home.example', protection: 'single' },
    ],
  });
});

test('counts only sign-ins that are new since the last time', async () => {
  await using plugin = await open();
  await plugin.collect('state');
  const old = [event('a', 'login', '2026-12-30T10:00:00Z')];
  const fresh = [
    event('c', 'login_failed', '2027-01-02T10:00:00Z', 'mallory'),
    event('b', 'login', '2027-01-02T10:00:00Z'),
  ];
  plugin.answer(events, pageOf([...fresh, ...old]));
  expect((await plugin.collect('state')).signIn).toMatchObject([{ signIns: 4, failures: 3 }]);
  const { signIn } = await plugin.collect('state');
  expect(signIn).toMatchObject([{ signIns: 4, failures: 3 }]);
  expect(signIn![0].failed![0]).toMatchObject({ user: 'mallory', address: '192.0.2.7' });
});

test('works without events, apps and rights for the parts', async () => {
  await using plugin = await open({
    'GET /api/v3/events/events/': pageOf([]),
    [events]: pageOf([]),
    'GET /api/v3/events/events/?actions=login&page_size=1': pageOf([]),
    'GET /api/v3/events/events/?actions=login_failed&page_size=1': pageOf([]),
    'GET /api/v3/core/applications/?page=1&page_size=100': pageOf([]),
    'GET /api/v3/providers/proxy/?page=1&page_size=100': pageOf([]),
    'GET /api/v3/tasks/workers/': reply(403),
    'GET /api/v3/outposts/instances/?page=1&page_size=100': reply(403),
  });
  const { signIn } = await plugin.collect('state');
  expect(signIn).toMatchObject([{ state: 'running', signIns: 0, failures: 0, parts: [] }]);
  expect(await plugin.collect('apps')).toMatchObject({ signIn: [{ apps: 0 }] });
});

test('says that no worker is running', async () => {
  await using plugin = await open({ 'GET /api/v3/tasks/workers/': [] });
  expect((await plugin.collect('state')).signIn).toMatchObject([
    { state: 'degraded', problem: 'No worker is running' },
  ]);
});

test('disables and enables a user', async () => {
  await using plugin = await open({
    'GET /api/v3/core/users/?username=sam': pageOf([{ pk: 7, username: 'sam' }]),
    'GET /api/v3/core/users/?username=nobody': pageOf([]),
    'PATCH /api/v3/core/users/7/': {},
  });
  await plugin.collect('state');
  await plugin.act('disableUser', 'authentik', { user: 'sam' });
  await plugin.act('enableUser', 'authentik', { user: 'sam' });
  expect(plugin.changes.map(({ path, body }) => [path, body])).toEqual([
    ['/api/v3/core/users/7/', { is_active: false }],
    ['/api/v3/core/users/7/', { is_active: true }],
  ]);
  await expect(plugin.act('disableUser', 'authentik', { user: 'nobody' })).rejects.toThrow('There is no user nobody');
});

test('gives the sign-ins of the past', async () => {
  await using plugin = await open({
    'GET /api/v3/events/events/volume/?actions=login&history_days=60': [
      { time: '2026-12-30T06:00:00Z', action: 'login', count: 2 },
      { time: '2026-12-31T06:00:00Z', action: 'login', count: 1 },
    ],
  });
  await plugin.collect('state');
  const points = await plugin.call('history.read', { item: { id: 'authentik' }, field: 'signIns' });
  expect((points as [number, number][]).map(([, value]) => value)).toEqual([0, 2, 2, 3]);
});

test('says that the token is wrong', async () => {
  await using plugin = await open();
  plugin.break(reply(403, { detail: 'Token invalid/expired' }));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
});
