import { type Answers, fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'https://checks.example.com/', key: 'test' };
const recorded = (name: string) => fixture(new URL(`fixtures/${name}.json`, import.meta.url));
const open = async (answers: Answers = {}, name = 'v5.1') =>
  openPlugin(folder, { answers: { ...(await recorded(name)), ...answers }, fields });
const list = 'GET /api/v3/checks/';

test('shows jobs', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Healthchecks', about: '7 jobs', cannot: [] });
  const jobs = Object.fromEntries((await plugin.collect()).job!.map((one) => [one.name, one]));
  expect(jobs).toMatchObject({
    'Sync photos': { state: 'succeeded', enabled: true, every: 3_600_000, took: 0, cannot: ['enable'] },
    'Nightly report': { state: 'succeeded', schedule: '0 4 * * *' },
    'Broken job': { state: 'failed', problem: expect.any(String) },
    'Old job': { state: 'scheduled', enabled: false, cannot: ['disable'] },
    'Never ran': { state: 'scheduled', enabled: true },
    'Long job': { state: 'running' },
  });
  expect(jobs['Nightly report'].every).toBeUndefined();
  expect(jobs['Old job'].nextAt).toBeUndefined();
  expect(jobs['Sync photos'].nextAt - jobs['Sync photos'].lastAt).toBe(3_600_000);
  expect(jobs['Sync photos'].link).toBe(`https://checks.example.com/checks/${jobs['Sync photos'].id}/details/`);
});

test('works with a key that may only read', async () => {
  await using plugin = await open({}, 'v5.1-read');
  expect(await plugin.test()).toMatchObject({ cannot: ['enable', 'disable'] });
  const { job } = await plugin.collect();
  expect(job).toHaveLength(7);
  expect(job![0].link).toBe('https://checks.example.com/');
});

test('shows late jobs and jobs without a name', async () => {
  const check = { uuid: 'a', name: '', slug: '', status: 'grace', started: false, last_ping: null, next_ping: null };
  await using plugin = await open({ [list]: { checks: [check] } });
  expect((await plugin.collect()).job).toMatchObject([{ name: 'Unnamed check', state: 'succeeded', problem: 'Late' }]);
  await using empty = await open({ [list]: { checks: [] } });
  expect(await empty.test()).toMatchObject({ about: '0 jobs', cannot: [] });
  expect((await empty.collect()).job).toEqual([]);
});

test('pauses and resumes', async () => {
  const check = (status: string) => ({
    ...{ uuid: status, name: status, status, started: false, last_ping: null, next_ping: null },
  });
  await using plugin = await open({
    [list]: { checks: [check('up'), check('paused')] },
    'POST /api/v3/checks/up/pause': {},
    'POST /api/v3/checks/paused/resume': {},
  });
  await plugin.collect();
  await plugin.act('disable', 'up');
  await plugin.act('enable', 'paused');
  expect(plugin.changes.map(({ path }) => path)).toEqual(['/api/v3/checks/up/pause', '/api/v3/checks/paused/resume']);
});

test('says what is wrong', async () => {
  await using plugin = await open();
  plugin.break(reply(401, { error: 'wrong api key' }));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break(reply(404));
  await expect(plugin.test()).rejects.toThrow('older than 3.0');
  plugin.break(reply(200, '<html>'));
  await expect(plugin.test()).rejects.toThrow('There is no Healthchecks');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
