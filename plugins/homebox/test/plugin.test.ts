import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const DUE = 'GET /api/v1/maintenance';
const EXPORT = 'GET /api/v1/entities/export';
const STATISTICS = 'GET /api/v1/groups/statistics';
const recorded = await fixture(new URL('fixtures/v0.json', import.meta.url));
const answers = Object.fromEntries(Object.entries(recorded).map(([key, value]) => [key.split('?')[0]!, value]));
const open = (more = {}, settings = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:3100', key: 'test' },
    settings,
  });
const day = (away: number) => new Date(Date.now() + away * 86_400_000).toLocaleDateString('en-CA');
const entry = (away: number) => ({
  id: 'a',
  name: 'Descale',
  description: 'With "vinegar"',
  cost: '0',
  completedDate: '',
  scheduledDate: day(away),
  itemName: 'Coffee machine',
  itemID: 'i1',
});
const head = 'HB.warranty_expires,HB.sold_date,HB.url,HB.name,HB.location,HB.archived,HB.lifetime_warranty';
const counts = { totalItems: 4, totalLocations: 2, totalWithWarranty: 4 };

test('shows recorded maintenance and counts', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '0.27.1' });
  const { stat } = await plugin.collect('counts');
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['items', 2],
    ['locations', 8],
  ]);
  expect((await plugin.collect('maintenance')).todo![0]).toMatchObject({
    name: 'Clean the filter',
    type: 'maintenance',
    place: 'Washing machine',
    wholeDay: true,
    state: 'overdue',
  });
});

test('shows maintenance only when it is near', async () => {
  await using plugin = await open({ [DUE]: [entry(3), { ...entry(20), id: 'b' }, { ...entry(0), id: 'c' }] });
  const { todo } = await plugin.collect('maintenance');
  expect(todo!.map(({ id, state }) => [id, state])).toEqual([
    ['a', 'open'],
    ['c', 'open'],
  ]);
});

test('shows warranties that end soon', async () => {
  const file = [
    head,
    `${day(10)},,https://home.example/item/i1,"Fridge, ""big""",Kitchen,false,false`,
    `${day(90)},,/item/i2,TV,Living room,false,false`,
    `${day(-1)},,/item/i3,Lamp,Hall,false,false`,
    `${day(10)},,/item/i4,Oven,Kitchen,true,false`,
    `${day(10)},${day(-5)},/item/i5,Bike,Garage,false,false`,
    ',,/location/l1,Kitchen,,false,false',
  ].join('\n');
  await using plugin = await open({ [EXPORT]: file, [STATISTICS]: counts });
  expect((await plugin.collect('warranties')).todo).toMatchObject([
    { id: 'warranty-i1', name: 'Fridge, "big"', type: 'warranty', place: 'Kitchen', cannot: ['complete'] },
  ]);
});

test('does not read the export without warranties', async () => {
  await using plugin = await open({ [STATISTICS]: { ...counts, totalWithWarranty: 0 }, [DUE]: null });
  expect(await plugin.collect('warranties', 'maintenance')).toEqual({ todo: [] });
  expect(plugin.sent.some(({ path }) => path?.endsWith('/export'))).toBe(false);
});

test('completes maintenance and keeps the rest of it', async () => {
  await using plugin = await open({ [DUE]: [entry(1)], 'PUT /api/v1/maintenance/a': {} });
  await plugin.collect('maintenance');
  await plugin.act('complete', 'a');
  expect(plugin.changes).toMatchObject([
    {
      path: '/api/v1/maintenance/a',
      body: { name: 'Descale', description: 'With "vinegar"', scheduledDate: day(1), completedDate: day(0) },
    },
  ]);
});

test('says what is wrong', async () => {
  await using plugin = await open({ [STATISTICS]: {} });
  await expect(plugin.test()).rejects.toThrow('There is no Homebox at this address');
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
