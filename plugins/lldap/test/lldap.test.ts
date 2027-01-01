import { type Answers, fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:17170', user: 'labstead', password: 'test' };
const recorded = await fixture(new URL('fixtures/v0.json', import.meta.url));
const open = (answers: Answers = {}) => openPlugin(folder, { answers: { ...recorded, ...answers }, fields });

test('shows users and groups', async () => {
  await using plugin = await open();
  await plugin.test();
  const { signIn, stat } = await plugin.collect();
  expect(signIn).toMatchObject([{ id: 'lldap', state: 'running', users: 3 }]);
  expect(stat).toMatchObject([{ id: 'groups', value: 3 }]);
});

test('works without users and groups', async () => {
  await using plugin = await open({ 'POST /api/graphql': { data: { users: [], groups: [] } } });
  expect(await plugin.collect()).toMatchObject({ signIn: [{ users: 0 }], stat: [{ value: 0 }] });
});

test('says that the password is wrong', async () => {
  await using plugin = await open({ 'POST /auth/simple/login': reply(401) });
  await expect(plugin.call('connect.session')).rejects.toMatchObject({
    code: 'login',
    message: 'The user name or password is wrong',
  });
});

test('passes on why LLDAP refuses', async () => {
  const refusal = { data: null, errors: [{ message: 'Unauthorized access to list of users' }] };
  await using plugin = await open({ 'POST /api/graphql': refusal });
  await expect(plugin.test()).rejects.toMatchObject({
    code: 'denied',
    message: 'Unauthorized access to list of users',
  });
});
