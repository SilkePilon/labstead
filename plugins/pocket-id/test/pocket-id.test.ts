import { type Answers, fixture, openPlugin, reply } from '@labstead/kit/test';
import { describe, expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:1411', key: 'test' };
const read = (name: string) => fixture(new URL(`fixtures/${name}.json`, import.meta.url));
const recorded = await read('v3');
const open = (answers: Answers = {}) => openPlugin(folder, { answers: { ...recorded, ...answers }, fields });
const newest = Object.keys(recorded).find((call) => call.includes('audit-logs') && call.includes('=100'))!;
const pageOf = (data: unknown[], totalItems = data.length) => ({ data, pagination: { totalPages: 1, totalItems } });

describe.each(['v2', 'v3'])('%s', async (version) => {
  const answers = await read(version);

  test('shows users and sign-ins', async () => {
    await using plugin = await openPlugin(folder, { answers, fields });
    expect((await plugin.test())?.version).toMatch(version.slice(1));
    const { signIn } = await plugin.collect();
    expect(signIn).toMatchObject([{ id: 'pocket-id', state: 'running', users: 2 }]);
    expect(signIn![0].failures).toBeUndefined();
  });

  test('says that the key is wrong', async () => {
    await using plugin = await openPlugin(folder, { answers, fields });
    plugin.break(reply(401));
    await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  });
});

test('shows which addresses use it', async () => {
  await using plugin = await open();
  await plugin.test();
  expect(await plugin.call('collect.apps.run')).toMatchObject({
    signIn: { apps: 1 },
    route: [{ host: 'photos.home.example', protection: 'single' }],
  });
});

test('counts only new sign-ins', async () => {
  await using plugin = await open();
  const { signIn: first } = await plugin.collect('status');
  const entry = { id: 'new', createdAt: '2027-01-02T10:00:00Z', username: 'alex', ipAddress: '192.0.2.7' };
  plugin.answer(newest, pageOf([entry]));
  const { signIn: second } = await plugin.collect('status');
  expect(second![0].signIns).toBe(first![0].signIns! + 1);
  expect((await plugin.collect('status')).signIn![0].signIns).toBe(second![0].signIns);
});

test('works without users, sign-ins and apps', async () => {
  const none = pageOf([]);
  const paths = ['users', 'clients', 'audit-logs'].map((name) => [`GET /api/admin/${name}`, none]);
  await using plugin = await openPlugin(folder, {
    answers: { ...Object.fromEntries(paths), 'GET /api/version/current': reply(404) },
    fields,
  });
  expect((await plugin.collect()).signIn).toMatchObject([{ users: 0, signIns: 0, apps: 0 }]);
});

test('disables a user when the key may do that', async () => {
  await using plugin = await open({
    'GET /api/admin/users': pageOf([{ id: 'u1', username: 'sam' }]),
    'PATCH /api/admin/users/00000000-0000-4000-8000-000000000000': reply(404),
    'PATCH /api/admin/users/u1': {},
  });
  expect(await plugin.test()).toMatchObject({ cannot: [] });
  await plugin.collect('status');
  await plugin.act('disableUser', 'pocket-id', { user: 'sam' });
  await plugin.act('enableUser', 'pocket-id', { user: 'sam' });
  expect(plugin.changes.slice(-2).map(({ body }) => body)).toEqual([{ disabled: true }, { disabled: false }]);
  await expect(plugin.act('disableUser', 'pocket-id', { user: 'nobody' })).rejects.toThrow('There is no user nobody');
});

test('does not offer that for a key that only reads', async () => {
  await using plugin = await open({
    'PATCH /api/admin/users/00000000-0000-4000-8000-000000000000': reply(403),
  });
  expect(await plugin.test()).toMatchObject({ cannot: ['disableUser', 'enableUser'] });
});
