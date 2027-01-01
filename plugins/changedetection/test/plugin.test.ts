import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const WATCHES = 'GET /api/v1/watch';
const INFO = 'GET /api/v1/systeminfo';
const answers = await fixture(new URL('fixtures/v0.json', import.meta.url));
const open = (more = {}, settings = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:5000', key: 'test' },
    settings,
  });
const watch = (more = {}) => ({
  url: 'http://192.0.2.20/a',
  title: null,
  page_title: null,
  last_changed: 0,
  last_checked: 1_798_804_200,
  last_error: false,
  paused: false,
  viewed: false,
  ...more,
});

test('shows recorded numbers without titles', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '0.71.5' });
  const all = await plugin.collect();
  expect(all.stat!.map(({ id, value }) => [id, value])).toEqual([
    ['pages', 3],
    ['changed', 1],
  ]);
  expect(all.todo).toMatchObject([{ id: 'all', name: 'Changed pages', count: 1 }]);
  expect(all.job).toMatchObject([{ id: 'all', state: 'succeeded', failures: 1, cannot: ['enable', 'disable'] }]);
  expect(all.issue).toMatchObject([{ name: '1 page fails', level: 'look' }]);
  expect(JSON.stringify(all)).not.toContain('page.html');
});

test('shows every page with its title when that is on', async () => {
  await using plugin = await open({}, { titles: true });
  const { todo, job, issue } = await plugin.collect();
  expect(todo).toMatchObject([{ name: 'Watch page.html', place: '192.0.2.1' }]);
  expect(job!.map(({ name, state }) => [name, state])).toEqual([
    ['Check of pages', 'succeeded'],
    ['Watch gone.html', 'failed'],
    ['Watch page.html', 'succeeded'],
    ['Watch news.html', 'succeeded'],
  ]);
  expect(job![1]!.problem).toContain('404');
  expect(issue).toEqual([]);
});

test('leaves paused pages out and shows a running check', async () => {
  await using plugin = await open({
    [WATCHES]: { a: watch({ paused: true, last_error: 'Failed' }), b: watch({ last_checked: 0 }) },
    [INFO]: { version: '0.50.0', watch_count: 2, queue_size: 1, all_paused: true },
  });
  const { job, issue } = await plugin.collect();
  expect(job).toMatchObject([{ state: 'running', waiting: 1, active: 0, failures: 0, enabled: false }]);
  expect(issue).toEqual([]);
});

test('works without pages', async () => {
  await using plugin = await open({ [WATCHES]: {} });
  expect(await plugin.collect()).toMatchObject({ stat: [{ value: 0 }, { value: 0 }], todo: [], job: [], issue: [] });
});

test('marks changes as viewed', async () => {
  const PUT = (id: string) => `PUT /api/v1/watch/${id}`;
  await using plugin = await open({
    [WATCHES]: { a: watch({ last_changed: 5 }), b: watch({ last_changed: 6, viewed: true }), c: watch() },
    [PUT('a')]: 'OK',
  });
  await plugin.collect();
  await plugin.act('complete', 'all');
  expect(plugin.changes).toMatchObject([{ path: '/api/v1/watch/a', body: { last_viewed: expect.any(Number) } }]);
});

test('checks, pauses and resumes', async () => {
  const id = '2e0432fb-b0e2-4b16-9134-1ee1f1639e49';
  await using plugin = await open(
    { [`GET /api/v1/watch/${id}`]: 'OK', [`PUT /api/v1/watch/${id}`]: 'OK' },
    { titles: true },
  );
  await plugin.collect();
  await plugin.act('run', `job:${id}`);
  await plugin.act('disable', `job:${id}`);
  await plugin.act('enable', `job:${id}`);
  expect(plugin.sent.find(({ path }) => path === `/api/v1/watch/${id}`)).toMatchObject({ query: { recheck: 1 } });
  expect(plugin.changes.map(({ body }) => body)).toEqual([{ paused: true }, { paused: false }]);
});

test('says what is wrong', async () => {
  await using plugin = await open({ [INFO]: {} });
  await expect(plugin.test()).rejects.toThrow('There is no changedetection.io at this address');
  plugin.break(reply(403, '"Invalid access - API key invalid."'));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
