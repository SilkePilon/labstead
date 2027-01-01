import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const STATUS = 'GET /api/tasks/status';
const answers = await fixture(new URL('fixtures/v5.json', import.meta.url));
const open = (more = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:8080', token: 'test' },
  });
const run = (more = {}) => ({
  task_key: null,
  task_type: 'scan',
  status: 'finished',
  created_at: '2027-01-01T09:00:00Z',
  started_at: '2027-01-01T09:00:01Z',
  ended_at: '2027-01-01T09:00:31Z',
  ...more,
});
const task = (more = {}) => ({
  name: 'update_switch_titledb',
  title: 'Scheduled Switch TitleDB update',
  enabled: true,
  manual_run: true,
  destructive: false,
  cron_string: '0 4 * * *',
  ...more,
});

test('shows recorded counts and a running scan', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '5.5.2' });
  const { stat, job } = await plugin.collect();
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['games', 4],
    ['platforms', 2],
    ['saves', 0],
    ['storage', 0],
  ]);
  expect(job![0]!.schedule).toBeUndefined();
  expect(job).toMatchObject([{ id: 'scan', state: 'running', lastAt: expect.any(Number), cannot: ['run'] }]);
});

test.each([
  [[run()], { state: 'succeeded', took: 30_000, cannot: [] }],
  [[run({ status: 'failed' }), run()], { state: 'failed', problem: 'The last run failed' }],
  [[run({ status: 'queued', started_at: null, ended_at: null }), run()], { state: 'running' }],
  [[], { state: 'scheduled', cannot: [] }],
])('reads the scans %#', async (runs, expected) => {
  await using plugin = await open({ [STATUS]: runs });
  expect((await plugin.collect('jobs')).job).toMatchObject([expected]);
});

test('shows other jobs that are on, without housekeeping', async () => {
  const scheduled = [
    task(),
    task({ name: 'scan_library', manual_run: false, cron_string: '0 3 * * *' }),
    task({ name: 'convert_images_to_webp', enabled: false }),
    task({ name: 'cleanup_zip_cache' }),
  ];
  const own = run({ task_key: 'update_switch_titledb', task_type: 'update' });
  await using plugin = await open({ 'GET /api/tasks': { scheduled }, [STATUS]: [own] });
  expect((await plugin.collect('jobs')).job).toMatchObject([
    { id: 'scan', schedule: '0 3 * * *', state: 'scheduled' },
    { id: 'update_switch_titledb', name: 'Switch TitleDB update', schedule: '0 4 * * *', state: 'succeeded' },
  ]);
});

test('starts a scan and another job', async () => {
  await using plugin = await open({
    [STATUS]: [],
    'GET /api/tasks': { scheduled: [task()] },
    'POST /api/tasks/scan': {},
    'POST /api/tasks/run/update_switch_titledb': {},
  });
  await plugin.collect('jobs');
  await plugin.act('run', 'scan');
  await plugin.act('run', 'update_switch_titledb');
  expect(plugin.changes.map(({ path }) => path)).toEqual(['/api/tasks/scan', '/api/tasks/run/update_switch_titledb']);
  plugin.answer('POST /api/tasks/scan', reply(409));
  await expect(plugin.act('run', 'scan')).rejects.toThrow('This job is running already');
  plugin.answer('POST /api/tasks/scan', reply(503));
  await expect(plugin.act('run', 'scan')).rejects.toThrow('RomM has no worker for this job');
});

test('works with a token that only reads, and says what is wrong', async () => {
  await using plugin = await open({ 'GET /api/tasks': reply(403), [STATUS]: reply(403) });
  expect((await plugin.collect('jobs')).job).toEqual([]);
  plugin.answer('GET /api/heartbeat', {});
  await expect(plugin.test()).rejects.toThrow('There is no RomM at this address');
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
