import { fixture, openPlugin, reply, series } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const TASKS = 'GET /ajax/emailstat';
const LOGIN = 'POST /login';
const CSRF = 'GET /api/v1/auth/csrf';
const STATUS = 'GET /api/v1/cwa/status';
const NEW_TASKS = 'GET /api/v1/tasks';
const none = { [CSRF]: reply(404), [NEW_TASKS]: reply(404), 'GET /api/v1/admin/info': reply(404) };
const classic = { ...none, ...(await fixture(new URL('fixtures/v0.json', import.meta.url))) };
const automated = await fixture(new URL('fixtures/automated-v5.json', import.meta.url));
const open = (more = {}, answers: object = classic) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:8083', user: 'alex', password: 'test' },
  });
const tasks = (...stats: number[]) => stats.map((stat) => ({ stat, taskMessage: 'Convert: Secret title' }));

test('shows recorded counts and tasks', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '0.6.28' });
  const { stat, job } = await plugin.collect();
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['books', 4],
    ['authors', 2],
    ['series', 0],
  ]);
  expect(job).toMatchObject([{ id: 'tasks', state: 'succeeded', waiting: 0, failures: 0 }]);
  expect(JSON.stringify(job)).not.toContain('Test book');
});

test('reads every state of the tasks', async () => {
  await using plugin = await open({ [TASKS]: tasks(1, 2, 0, 0) });
  const jobOf = async () => (await plugin.collect('tasks')).job![0];
  expect(await jobOf()).toMatchObject({ state: 'running', waiting: 2, active: 1, failures: 1 });
  plugin.answer(TASKS, tasks(3, 1));
  expect(await jobOf()).toMatchObject({ state: 'failed', problem: 'The last task failed' });
  plugin.answer(TASKS, []);
  expect(await jobOf()).toMatchObject({ state: 'scheduled' });
});

test('shows the automated version with its import', async () => {
  await using plugin = await open({}, automated);
  expect(await plugin.test()).toEqual({ version: '5.0.0' });
  const { stat, job } = await plugin.collect();
  expect(stat).toMatchObject([{ id: 'books', value: 1 }, {}, {}]);
  expect(job).toMatchObject([{ id: 'tasks' }, { id: 'import', state: 'succeeded', waiting: 0 }]);
});

test('tells when the import fails or does not run', async () => {
  const status = (state: string, ingest = true) => ({ ingest: { state, retry_queue_size: 2 }, services: { ingest } });
  await using plugin = await open({ [STATUS]: status('error') }, automated);
  const importOf = async () => (await plugin.collect('tasks')).job!.find(({ id }) => id === 'import');
  expect(await importOf()).toMatchObject({ state: 'failed', waiting: 2, problem: 'The last import failed' });
  plugin.answer(STATUS, status('processing'));
  expect(await importOf()).toMatchObject({ state: 'running' });
  plugin.answer(STATUS, status('unknown', false));
  expect(await importOf()).toMatchObject({ state: 'failed', problem: 'The import does not run' });
  plugin.answer(STATUS, reply(403, { error: { code: 'forbidden' } }));
  expect(await importOf()).toBeUndefined();
});

test('signs in to the automated version', async () => {
  await using plugin = await open({}, automated);
  await plugin.call('connect.session');
  expect(plugin.changes).toMatchObject([
    { path: '/api/v1/auth/login', body: { username: 'alex' }, headers: { 'X-CSRFToken': 'secret' } },
  ]);
});

test('signs in with the token of the form', async () => {
  await using plugin = await open();
  expect(await plugin.call('connect.session')).toEqual({ ttl: '24h' });
  expect(plugin.changes).toMatchObject([{ path: '/login', body: { csrf_token: 'a"b', username: 'alex' } }]);
});

test('signs in again when the session has ended', async () => {
  await using plugin = await open({ [TASKS]: series('<html>Login</html>', tasks(3)) });
  expect((await plugin.collect('tasks')).job).toMatchObject([{ state: 'succeeded' }]);
  expect(plugin.changes).toHaveLength(1);
});

test('says what is wrong', async () => {
  await using plugin = await open({ [LOGIN]: reply(401, '<html></html>') });
  await expect(plugin.call('connect.session')).rejects.toMatchObject({ code: 'login' });
  plugin.answer(LOGIN, reply(429));
  await expect(plugin.call('connect.session')).rejects.toMatchObject({ code: 'limit' });
  plugin.answer('GET /login', '<html></html>');
  await expect(plugin.call('connect.session')).rejects.toThrow('There is no Calibre-Web at this address');
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
