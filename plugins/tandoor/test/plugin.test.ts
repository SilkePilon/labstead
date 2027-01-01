import { fixture, openPlugin, reply, series } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const MEALS = 'GET /api/meal-plan/';
const ENTRIES = 'GET /api/shopping-list-entry/';
const RECIPES = 'GET /api/recipe/';
const recorded = await fixture(new URL('fixtures/v2.json', import.meta.url));
const answers = Object.fromEntries(Object.entries(recorded).map(([key, value]) => [key.split('?')[0]!, value]));
const open = (more = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:8080', token: 'test' },
  });
const page = (results: object[], next: string | null = null) => ({ count: results.length, next, results });

test('shows recorded meals, the shopping list and recipes', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '2.7.12' });
  const { stat } = await plugin.collect('recipes');
  expect(stat).toMatchObject([{ value: 2 }]);
  const { todo } = await plugin.collect('meals', 'shopping');
  expect(todo).toMatchObject([
    { name: 'Chili', type: 'meal', place: 'Dinner', wholeDay: true },
    { name: 'Leftovers', type: 'meal' },
    { id: 'shopping', count: 2, cannot: ['complete'] },
  ]);
  expect(JSON.stringify(todo)).not.toContain('Milk');
});

test('counts open items on every page', async () => {
  const later = new Date(Date.now() + 86_400_000).toISOString();
  await using plugin = await open({
    [ENTRIES]: series(
      page([{ checked: false }, { checked: true }, { checked: false, delay_until: later }], 'more'),
      page([{ checked: false, delay_until: '2020-01-01T00:00:00Z' }]),
    ),
  });
  expect((await plugin.collect('shopping')).todo).toMatchObject([{ count: 2 }]);
});

test('works without anything planned', async () => {
  await using plugin = await open({ [MEALS]: page([]), [ENTRIES]: page([{ checked: true }]) });
  expect(await plugin.collect('meals', 'shopping')).toEqual({ todo: [] });
});

test('says what is wrong', async () => {
  await using plugin = await open({ [RECIPES]: reply(403, '{"detail":"Authentication credentials"}') });
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break(reply(500));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'service' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
