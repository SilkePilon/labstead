import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const BILLS = 'GET /api/v1/bills';
const SUMMARY = 'GET /api/v1/summary/basic';
const recorded = await fixture(new URL('fixtures/v6.json', import.meta.url));
const answers = Object.fromEntries(Object.entries(recorded).map(([key, value]) => [key.split('?')[0]!, value]));
const open = (more = {}, settings = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:8080', token: 'test' },
    settings,
  });
const day = (away: number) => `${new Date(Date.now() + away * 86_400_000).toLocaleDateString('en-CA')}T00:00:00+00:00`;
const bill = (id: string, due: number[], paid: number[] = [], active = true) => ({
  id,
  attributes: {
    name: `Bill ${id}`,
    active,
    pay_dates: due.map(day),
    paid_dates: paid.map((at) => ({ date: day(at) })),
  },
});
const page = (...data: object[]) => ({ data, meta: { pagination: { total_pages: 1 } } });
const four = page(bill('1', [-3]), bill('2', [-5, 2], [-5]), bill('3', [1], [0]), bill('4', [4], [], false));

test('shows numbers without names and amounts', async () => {
  await using plugin = await open({ [BILLS]: four });
  expect(await plugin.test()).toEqual({ version: '6.7.25' });
  const { stat, todo } = await plugin.collect();
  expect(stat).toMatchObject([{ id: 'bills', value: 2 }]);
  expect(stat).toHaveLength(1);
  expect(todo).toMatchObject([
    { id: 'late', name: 'Overdue bills', state: 'overdue', count: 1, cannot: ['complete'] },
    { id: 'open', name: 'Bills to pay', state: 'open', count: 1, wholeDay: true },
  ]);
  expect(JSON.stringify(todo)).not.toContain('Bill 1');
  expect(plugin.sent.some(({ path }) => path === '/api/v1/summary/basic')).toBe(false);
});

test('shows recorded bills and the net worth when that is on', async () => {
  await using plugin = await open({}, { names: true, amounts: true });
  const { stat, todo } = await plugin.collect();
  expect(todo!.map(({ name }) => name)).toEqual(['Insurance', 'Rent']);
  expect(stat!.find(({ name }) => name === 'Net worth')).toMatchObject({ value: 1200, unit: 'EUR' });
});

test('reads every page', async () => {
  await using plugin = await open({
    [BILLS]: { data: [bill('1', [1])], meta: { pagination: { total_pages: 9 } } },
  });
  expect((await plugin.collect('bills')).stat).toMatchObject([{ value: 3 }]);
  expect(plugin.sent.map(({ query }) => query!.page)).toEqual([1, 2, 3]);
});

test('works without bills', async () => {
  await using plugin = await open({ [BILLS]: page(), [SUMMARY]: {} }, { amounts: true });
  expect(await plugin.collect()).toMatchObject({ stat: [{ value: 0 }], todo: [] });
});

test('says what is wrong', async () => {
  await using plugin = await open({ 'GET /api/v1/about': {} });
  await expect(plugin.test()).rejects.toThrow('There is no Firefly III at this address');
  plugin.break(reply(401, '{"message":"Unauthenticated."}'));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
