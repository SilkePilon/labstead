import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const STATUS = 'GET /api/status/';
const SUMMARY = 'GET /api/tasks/summary/?days=7';
const answers = await fixture(new URL('fixtures/v3.json', import.meta.url));
const open = (more = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:8000', token: 'test' },
  });
const healthy = answers[STATUS] as { tasks: object; database: object };
const row = (more = {}) => ({
  task_type: 'consume_file',
  pending_count: 0,
  failure_count: 0,
  avg_duration_seconds: 2,
  last_run: '2027-01-01T09:00:00Z',
  last_success: '2027-01-01T09:00:02Z',
  last_failure: null,
  ...more,
});

test('shows recorded counts, jobs and health', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '3.5.1', cannot: ['run'] });
  const { stat } = await plugin.collect('counts');
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['inbox', 4],
    ['documents', 4],
  ]);
  const { stat: free, job, issue } = await plugin.collect('jobs', 'health');
  expect(free).toContainEqual(expect.objectContaining({ id: 'free', value: 272 }));
  expect(job).toMatchObject([
    { id: 'consume_file', state: 'failed', failures: 1, problem: '1 failed in Paperless', cannot: ['run'] },
    { id: 'sanity_check', state: 'succeeded', lastAt: expect.any(Number), cannot: [] },
  ]);
  expect(issue).toEqual([]);
});

test('reads every state of a job', async () => {
  await using plugin = await open({
    [SUMMARY]: [
      row({ pending_count: 3 }),
      row({ task_type: 'mail_fetch', failure_count: 2, last_failure: '2027-01-01T08:00:00Z' }),
      row({ task_type: 'train_classifier', last_success: null, avg_duration_seconds: null }),
      row({ task_type: 'bulk_delete' }),
    ],
  });
  expect((await plugin.collect('jobs')).job).toMatchObject([
    { state: 'running', waiting: 3, took: 2000 },
    { name: 'Paperless mail import', state: 'succeeded', failures: 2 },
    { name: 'Training of Paperless', state: 'scheduled' },
  ]);
  plugin.answer(SUMMARY, reply(404));
  expect((await plugin.collect('jobs')).job).toEqual([]);
});

test('shows broken parts', async () => {
  const tasks = { ...healthy.tasks, redis_status: 'ERROR', celery_status: 'WARNING', index_status: 'OK' };
  await using plugin = await open({
    [STATUS]: { ...healthy, tasks, database: { ...healthy.database, status: 'ERROR' } },
  });
  const { issue } = await plugin.collect('health');
  expect(issue!.map(({ id, level }) => [id, level])).toEqual([
    ['database', 'bad'],
    ['redis', 'bad'],
    ['celery', 'bad'],
  ]);
  const again = (await plugin.collect('health')).issue;
  expect(again![0]!.since).toBe(issue![0]!.since);
});

test('works without an inbox', async () => {
  await using plugin = await open({ 'GET /api/statistics/': { documents_total: 0, documents_inbox: null } });
  expect((await plugin.collect('counts')).stat).toMatchObject([{ id: 'documents', value: 0 }]);
});

test('starts a job', async () => {
  await using plugin = await open({ 'POST /api/tasks/run/': { task_id: 'x' } });
  await plugin.collect('jobs');
  await plugin.act('run', 'sanity_check');
  expect(plugin.changes.map(({ path, body }) => [path, body])).toEqual([
    ['/api/tasks/run/', { task_type: 'sanity_check' }],
  ]);
});

test('says what is wrong', async () => {
  await using plugin = await open();
  plugin.answer('GET /api/ui_settings/', { user: { is_superuser: true } });
  expect(await plugin.test()).toMatchObject({ cannot: [] });
  plugin.answer(STATUS, reply(403));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'denied' });
  plugin.answer(STATUS, {});
  await expect(plugin.test()).rejects.toThrow('There is no Paperless-ngx at this address');
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
