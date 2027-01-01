import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const INFO = 'GET /ocs/v2.php/apps/serverinfo/api/v1/info?format=json&skipApps=false&skipUpdate=true';
const USER = 'GET /ocs/v2.php/cloud/user?format=json';
const CHECKS = 'GET /settings/ajax/checksetup';
const answers = await fixture(new URL('fixtures/v34.json', import.meta.url));
const address = 'https://192.0.2.10';
const admin = { address, token: 'test', user: 'alex', password: 'test' };
const open = (more = {}, fields: Record<string, string> = admin) =>
  openPlugin(new URL('..', import.meta.url), { answers: { ...answers, ...more }, fields });
const status = (more = {}) => ({
  installed: true,
  maintenance: false,
  needsDbUpgrade: false,
  versionstring: '34.0.6',
  productname: 'Nextcloud',
  ...more,
});

test('shows recorded counts and warnings', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '34.0.6' });
  const { stat, issue, update } = await plugin.collect();
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['active', 1],
    ['files', 80],
    ['free', expect.any(Number)],
    ['users', 1],
  ]);
  expect(issue).toMatchObject([
    { id: 'setup', name: 'Nextcloud has 8 warnings', why: expect.stringMatching(/4 more$/) },
  ]);
  expect(update).toEqual([]);
});

test('works with only the token', async () => {
  await using plugin = await open({}, { address, token: 'test' });
  expect(await plugin.test()).toEqual({ version: '34.0.6' });
  expect((await plugin.collect('issues')).issue).toEqual([]);
  expect(plugin.sent.map(({ path }) => path)).not.toContain('/settings/ajax/checksetup');
});

test('says that background jobs do not run', async () => {
  const late = { 'OCA\\Settings\\SetupChecks\\CronInfo': { name: 'Cron last run', severity: 'error' } };
  const fine = { 'OCA\\Settings\\SetupChecks\\FileLocking': { name: 'File locking', severity: 'info' } };
  await using plugin = await open({ [CHECKS]: { system: { ...late, ...fine } } });
  expect((await plugin.collect('issues')).issue).toMatchObject([
    { id: 'background', name: 'Background jobs of Nextcloud do not run', since: expect.any(Number) },
  ]);
  await plugin.collect('issues');
  expect(plugin.sent.filter(({ path }) => path === '/settings/ajax/checksetup')).toHaveLength(1);
});

test('shows maintenance mode and an update that has to finish', async () => {
  await using plugin = await open({ 'GET /status.php': status({ maintenance: true }), [INFO]: reply(503) });
  expect(await plugin.test()).toEqual({ version: '34.0.6', about: 'Maintenance mode' });
  expect((await plugin.collect('issues')).issue).toMatchObject([{ id: 'maintenance', level: 'look' }]);
  plugin.answer('GET /status.php', status({ needsDbUpgrade: true }));
  expect((await plugin.collect('issues')).issue).toMatchObject([{ id: 'upgrade', level: 'bad' }]);
});

test('shows apps with an update', async () => {
  const system = { version: '34.0.6.2', apps: { app_updates: { calendar: '6.1.0', notes: '5.0.1' } } };
  await using plugin = await open({ [INFO]: { ocs: { data: { nextcloud: { system } } } } });
  expect((await plugin.collect('updates')).update).toMatchObject([
    {
      installed: '34.0.6.2',
      available: '2 apps',
      packages: [
        { name: 'calendar', available: '6.1.0' },
        { name: 'notes', available: '5.0.1' },
      ],
    },
  ]);
});

test('says what is wrong', async () => {
  await using plugin = await open();
  plugin.answer(USER, { ocs: { data: { groups: ['family'] } } });
  await expect(plugin.test()).rejects.toThrow('alex is not an admin of Nextcloud');
  plugin.answer(USER, reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.answer('GET /status.php', '<html>');
  await expect(plugin.test()).rejects.toThrow('There is no Nextcloud at this address');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
