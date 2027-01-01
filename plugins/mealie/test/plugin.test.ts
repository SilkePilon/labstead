import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const MEALS = 'GET /api/households/mealplans';
const LISTS = 'GET /api/households/shopping/lists';
const ITEMS = 'GET /api/households/shopping/items';
const recorded = await fixture(new URL('fixtures/v3.json', import.meta.url));
const answers = Object.fromEntries(Object.entries(recorded).map(([key, value]) => [key.split('?')[0]!, value]));
const open = (more = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:9925', token: 'test' },
  });
const page = (...items: object[]) => ({ total: items.length, items });

test('shows recorded meals, shopping lists and recipes', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '3.33.0' });
  expect((await plugin.collect('meals')).todo).toMatchObject([
    { id: 'meal-1', name: 'Pancakes', type: 'meal', place: 'Dinner', wholeDay: true, state: 'open' },
    { id: 'meal-2', name: 'Leftovers', place: 'Lunch' },
  ]);
  expect((await plugin.collect('lists')).todo!.filter(({ type }) => type === 'shopping')).toMatchObject([
    { name: 'Groceries', count: 3, cannot: ['complete'] },
  ]);
  expect((await plugin.collect('recipes')).stat).toMatchObject([{ id: 'recipes', value: 3 }]);
});

test('asks for the days of the setting', async () => {
  await using plugin = await openPlugin(new URL('..', import.meta.url), {
    answers,
    fields: { address: 'http://192.0.2.10:9925', token: 'test' },
    settings: { days: 2 },
  });
  await plugin.collect('meals');
  const { start_date: from, end_date: to } = plugin.sent.find(({ path }) => path === '/api/households/mealplans')!
    .query as Record<string, string>;
  expect(Date.parse(to!) - Date.parse(from!)).toBe(86_400_000);
});

test('shows a meal of several days today', async () => {
  await using plugin = await open({
    [MEALS]: page({ id: 9, date: '2020-01-01', endDate: '2099-01-01', entryType: 'dinner', title: '', recipe: null }),
  });
  const [meal] = (await plugin.collect('meals')).todo!;
  expect(meal).toMatchObject({ name: 'Dinner', state: 'open' });
  expect(new Date(meal.dueAt).toDateString()).toBe(new Date().toDateString());
});

test('works without anything planned', async () => {
  await using plugin = await open({ [MEALS]: page(), [LISTS]: page({ id: 'a', name: 'Groceries' }), [ITEMS]: page() });
  expect(await plugin.collect('meals', 'lists')).toEqual({ todo: [] });
});

test('says what is wrong', async () => {
  await using plugin = await open({ 'GET /api/app/about': {} });
  await expect(plugin.test()).rejects.toThrow('There is no Mealie at this address');
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
