import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const TASKS = 'GET /api/v1/tasks';
const recorded = await fixture(new URL('fixtures/v2.json', import.meta.url));
const answers = Object.fromEntries(Object.entries(recorded).map(([key, value]) => [key.split('?')[0]!, value]));
const open = (more = {}, settings = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:3456', token: 'test' },
    settings,
  });
const HOUR = 3_600_000;
const task = (id: number, hours: number) => ({
  id,
  title: `Task ${id}`,
  description: 'Keep this',
  due_date: new Date(Date.now() + hours * HOUR).toISOString(),
  repeat_after: 604_800,
  project_id: 2,
});
const two = [task(1, -30), task(2, 0.01)];

test('shows numbers without titles', async () => {
  await using plugin = await open({ [TASKS]: two });
  expect(await plugin.test()).toEqual({ version: '2.9.1' });
  const { stat, todo } = await plugin.collect();
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['due', 2],
    ['overdue', 1],
  ]);
  expect(todo).toMatchObject([
    { id: 'overdue', state: 'overdue', count: 1, cannot: ['complete'] },
    { id: 'open', name: 'Tasks today', state: 'open', count: 1, wholeDay: true },
  ]);
  expect(JSON.stringify(todo)).not.toContain('Task 1');
});

test('shows recorded tasks with their project when titles are on', async () => {
  await using plugin = await open({}, { titles: true });
  const { todo } = await plugin.collect();
  expect(todo!.length).toBeGreaterThan(0);
  expect(todo![0]).toMatchObject({ type: 'task', name: 'Pay the gardener', place: 'House', state: 'overdue' });
});

test('asks for the days of the setting and for every page', async () => {
  const more = { 'x-pagination-total-pages': '2' };
  await using plugin = await open({ [TASKS]: reply(200, two, more) }, { days: 3 });
  const { stat, todo } = await plugin.collect();
  expect(stat![0]!.value).toBe(4);
  expect(todo![1]).toMatchObject({ name: 'Tasks', count: 2 });
  const asked = plugin.sent.filter(({ path }) => path === '/api/v1/tasks');
  expect(asked.map(({ query }) => query!.page)).toEqual([1, 2]);
  const before = /due_date < "([^"]+)"/.exec(String(asked[0]!.query!.filter))![1]!;
  expect(Date.parse(before) - Date.now()).toBeGreaterThan(2 * 24 * HOUR);
});

test('works with the path of older versions and without tasks', async () => {
  await using plugin = await open({ [TASKS]: reply(404), 'GET /api/v1/tasks/all': null });
  expect(await plugin.collect()).toMatchObject({ stat: [{ value: 0 }, { value: 0 }], todo: [] });
});

test('completes a task and keeps the rest of it', async () => {
  const one = task(2, 1);
  await using plugin = await open(
    { [TASKS]: [one], 'GET /api/v1/tasks/2': one, 'POST /api/v1/tasks/2': {} },
    { titles: true },
  );
  await plugin.collect();
  await plugin.act('complete', '2');
  expect(plugin.changes.map(({ path, body }) => [path, body])).toEqual([['/api/v1/tasks/2', { ...one, done: true }]]);
});

test('says what is wrong', async () => {
  await using plugin = await open({ 'GET /api/v1/info': {} });
  await expect(plugin.test()).rejects.toThrow('There is no Vikunja at this address');
  plugin.answer('GET /api/v1/info', { version: 'v2.9.1' });
  plugin.answer(TASKS, reply(401, '{"code":11}'));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
