import { readFile } from 'node:fs/promises';
import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { describe, expect, it } from 'vitest';
import { lifeOf, stateOf } from '../src/disks.ts';
import { type Attribute, problemOf } from '../src/words.ts';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:8080' };
const DAY = 86_400_000;
const SUMMARY = 'GET /api/summary';

interface Summary {
  data: { summary: Record<string, { device: Record<string, unknown>; smart?: { collector_date: string } | null }> };
}
const open = async (version: string, age = 60_000, seen?: Record<string, object[]>) => {
  const path = new URL(`fixtures/${version}.json`, import.meta.url);
  const raw = JSON.parse(await readFile(path, 'utf8')) as { calls: Record<string, { $list: Summary[] }> };
  const [summary] = raw.calls[SUMMARY]!.$list;
  const at = new Date(Date.now() - age).toISOString();
  for (const { smart } of Object.values(summary!.data.summary)) if (smart) smart.collector_date = at;
  const plugin = await openPlugin(folder, {
    answers: { ...(await fixture(path)), [SUMMARY]: summary },
    fields,
    ...(seen && { seen }),
  });
  return { plugin, summary: summary! };
};
const named = (disks: { name: string }[], name: string) => disks.find((one) => one.name === name);

describe.each(['original', 'fork'])('the %s Scrutiny', (version) => {
  it('reads disks with their health', async () => {
    const { plugin } = await open(version);
    await using _ = plugin;
    expect(await plugin.test()).toMatchObject({ about: '7 disks', ...(version === 'fork' && { version: '2.5.0' }) });
    const { disk } = await plugin.collect();
    expect(disk).toHaveLength(7);
    expect(named(disk!, 'Bay 1')).toMatchObject({
      state: 'healthy',
      type: 'hdd',
      model: 'Seagate IronWolf 8TB',
      temperature: 32,
      runtime: 1730 * 3_600_000,
      badSectors: 0,
      path: '/dev/sda',
    });
    expect(named(disk!, 'Bay 1')).not.toHaveProperty('lifeLeft');
    expect(named(disk!, 'Old NVMe 256GB')).toMatchObject({
      state: 'degraded',
      problem: '7 damaged blocks',
      lifeLeft: 97,
      written: 65_602_088 * 512_000,
    });
    expect(named(disk!, 'WD Red 4TB')).toMatchObject({ state: 'failed', badSectors: 1983 });
    expect(named(disk!, 'WD Red 4TB')).toMatchObject({
      problem: expect.stringMatching(/^1975 sectors were replaced, /),
    });
    expect(named(disk!, 'Samsung SSD 860 EVO 500GB')).toMatchObject({
      problem: '108 transfer errors, check the cable',
      lifeLeft: 98,
    });
    expect(named(disk!, 'Seagate Exos SAS')).toMatchObject({ state: 'degraded', badSectors: 56 });
    expect(named(disk!, 'New disk')).not.toHaveProperty('state');
  });
});

it('reads the details of a disk again only after a new measurement', async () => {
  const { plugin } = await open('original');
  await using _ = plugin;
  const details = () => plugin.sent.filter(({ path }) => path?.includes('/details')).length;
  await plugin.collect();
  expect(details()).toBe(6);
  await plugin.collect();
  expect(details()).toBe(6);
});

it('follows the threshold that is set in Scrutiny', async () => {
  const { plugin } = await open('original');
  await using _ = plugin;
  plugin.answer('GET /api/settings', { settings: { metrics: { status_threshold: 1 } } });
  const { disk } = await plugin.collect();
  expect(named(disk!, 'Old NVMe 256GB')).toMatchObject({ state: 'healthy' });
  expect(named(disk!, 'Old NVMe 256GB')).not.toHaveProperty('problem');
  expect(named(disk!, 'WD Red 4TB')).toMatchObject({ state: 'failed' });
});

it('says when a disk was not measured for days', async () => {
  const { plugin } = await open('original', 5 * DAY + 60_000);
  await using _ = plugin;
  const { disk } = await plugin.collect();
  expect(named(disk!, 'Bay 1')).toMatchObject({ state: 'healthy', problem: 'Last measured 5 days ago' });
  expect(named(disk!, 'Bay 1')).not.toHaveProperty('temperature');
});

it('leaves the temperature to a plugin that measures more often', async () => {
  const id = '25b69313-beae-5849-8af4-bf6986ab425c';
  const from = [
    { plugin: 'scrutiny', connection: 'kit', id },
    { plugin: 'machines', connection: 'home', id: 'x' },
  ];
  const seen = { disk: [{ kind: 'disk', id, name: 'Bay 1', temperature: 40, from }] };
  for (const [age, temperature] of [
    [60_000, 32],
    [DAY / 2, undefined],
  ]) {
    const { plugin } = await open('original', age, seen);
    await using _ = plugin;
    const { disk } = await plugin.collect();
    expect((named(disk!, 'Bay 1') as { temperature?: number }).temperature).toBe(temperature);
  }
});

it('leaves out archived disks', async () => {
  const { plugin, summary } = await open('original');
  await using _ = plugin;
  for (const { device } of Object.values(summary.data.summary)) device.archived = device.label !== 'Bay 1';
  plugin.answer(SUMMARY, summary);
  expect((await plugin.collect()).disk).toHaveLength(1);
});

it('shows nothing when there are no disks', async () => {
  const { plugin } = await open('original');
  await using _ = plugin;
  plugin.answer(SUMMARY, { success: true, data: { summary: {} } });
  expect(await plugin.test()).toMatchObject({ about: '0 disks' });
  expect((await plugin.collect()).disk ?? []).toHaveLength(0);
});

it('says what is wrong', async () => {
  await using locked = await openPlugin(folder, { answers: { [SUMMARY]: reply(401) }, fields });
  await expect(locked.test()).rejects.toMatchObject({ code: 'login' });
  await using other = await openPlugin(folder, { answers: { [SUMMARY]: '<html></html>' }, fields });
  await expect(other.test()).rejects.toThrow('There is no Scrutiny at this address');
  await using broken = await openPlugin(folder, { answers: { [SUMMARY]: reply(500) }, fields });
  await expect(broken.collect()).rejects.toThrow();
});

const attribute = (id: string, status: number, raw: number, more: Partial<Attribute> = {}): Attribute => ({
  attribute_id: id,
  value: 100,
  raw_value: raw,
  status,
  ...more,
});

it('names problems in words people know', () => {
  expect(problemOf({ '5': attribute('5', 0, 9) }, {})).toBeUndefined();
  expect(problemOf({ '4': attribute('4', 2, 86) }, {})).toBeUndefined();
  expect(problemOf({ '197': attribute('197', 4, 1) }, {})).toBe('1 sector cannot be read');
  expect(problemOf({ '188': attribute('188', 4, 4_295_032_833, { transformed_value: 3 }) }, {})).toBe(
    '3 commands timed out',
  );
  expect(problemOf({ '190': attribute('190', 1, 77) }, { '190': { display_name: 'Airflow Temperature' } })).toBe(
    'Airflow Temperature is outside its limits',
  );
});

it('knows states and the life that is left', () => {
  expect([0, 1, 2, 3, 8].map((status) => stateOf(status, 3))).toEqual([
    'healthy',
    'failed',
    'degraded',
    'failed',
    'healthy',
  ]);
  const ssd = { device_name: 'sda', device_status: 0, device_protocol: 'ATA', rotational_speed: 0 };
  expect(lifeOf({ '202': attribute('202', 0, 0, { value: 83 }) }, ssd)).toBe(83);
  expect(lifeOf({ '202': attribute('202', 0, 0, { value: 83, name: 'Data_Address_Mark_Errs' }) }, ssd)).toBeUndefined();
  expect(lifeOf({ '202': attribute('202', 0, 0, { value: 83 }) }, { ...ssd, rotational_speed: 7200 })).toBeUndefined();
  expect(lifeOf({ percentage_used: attribute('percentage_used', 0, 0, { value: 130 }) }, ssd)).toBe(0);
});
