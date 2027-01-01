import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const VOLATILE = 'GET /api/stock/volatile';
const CHORES = 'GET /api/chores';
const TASKS = 'GET /api/tasks';
const ENTRIES = 'GET /api/objects/shopping_list';
const recorded = await fixture(new URL('fixtures/v4.json', import.meta.url));
const answers = Object.fromEntries(Object.entries(recorded).map(([key, value]) => [key.split('?')[0]!, value]));
const open = (more = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:9283', key: 'test' },
  });
const day = (away: number) => new Date(Date.now() + away * 86_400_000).toLocaleDateString('en-CA');
const chore = (id: number, next: string | null, more = {}) => ({
  chore_id: id,
  chore_name: `Chore ${id}`,
  track_date_only: 1,
  next_estimated_execution_time: next,
  ...more,
});

test('shows recorded food, missing products and the shopping list', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '4.7.1' });
  const { todo, stat } = await plugin.collect('food');
  expect(todo).toMatchObject([
    { id: 'food-1', name: 'Yogurt', type: 'expiry', place: 'Fridge', wholeDay: true },
    { id: 'food-3', name: 'Chicken', state: 'overdue' },
    { id: 'missing', type: 'shopping', count: 1, cannot: ['complete'] },
  ]);
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['expiring', 2],
    ['missing', 1],
  ]);
  const lists = (await plugin.collect('lists')).todo!.filter(({ id }) => id.startsWith('list-'));
  expect(lists).toMatchObject([{ name: 'Shopping list', count: 1 }]);
});

test('shows chores and tasks that are near', async () => {
  await using plugin = await open({
    [CHORES]: [
      chore(1, `${day(-2)} 23:59:59`),
      chore(2, `${day(1)} 23:59:59`),
      chore(3, `${day(9)} 23:59:59`),
      chore(4, null),
      chore(5, '2999-12-31 23:59:59'),
      chore(6, `${day(0)} 00:00:01`, { track_date_only: 0 }),
    ],
    [TASKS]: [
      { id: 1, name: 'Task 1', due_date: day(0), category: { name: 'House' } },
      { id: 2, name: 'Task 2', due_date: null },
    ],
  });
  const { todo } = await plugin.collect('chores');
  expect(todo!.map(({ id, state }) => [id, state])).toEqual([
    ['chore-1', 'overdue'],
    ['chore-2', 'open'],
    ['chore-6', 'overdue'],
    ['task-1', 'open'],
  ]);
  expect(todo!.at(-1)).toMatchObject({ type: 'task', place: 'House' });
  expect(todo![2]!.wholeDay).toBeUndefined();
});

test('works with an empty household', async () => {
  const none = { due_products: [], overdue_products: [], expired_products: [], missing_products: [] };
  await using plugin = await open({ [VOLATILE]: none, [CHORES]: [], [TASKS]: [], [ENTRIES]: [] });
  expect(await plugin.collect()).toMatchObject({ todo: [], stat: [{ value: 0 }, { value: 0 }] });
});

test('completes chores and tasks', async () => {
  await using plugin = await open({
    [CHORES]: [chore(4, `${day(0)} 23:59:59`)],
    [TASKS]: [{ id: 7, name: 'Task', due_date: day(0) }],
    'POST /api/chores/4/execute': {},
    'POST /api/tasks/7/complete': {},
  });
  await plugin.collect('chores');
  await plugin.act('complete', 'chore-4');
  await plugin.act('complete', 'task-7');
  expect(plugin.changes.map(({ path }) => path)).toEqual(['/api/chores/4/execute', '/api/tasks/7/complete']);
});

test('says what is wrong', async () => {
  await using plugin = await open({ 'GET /api/system/info': {} });
  await expect(plugin.test()).rejects.toThrow('There is no Grocy at this address');
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
