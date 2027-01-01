import { describe, expect, it } from 'vitest';
import { type Item, type Kind, type Recipe, standardKinds } from '../src/index.ts';
import {
  checkRecipe,
  faultsOf,
  parseAmount,
  parseFilter,
  type Reading,
  readRecipe,
  say,
  spanOf,
  targetsOf,
} from '../src/recipe-entry.ts';

const now = Date.UTC(2027, 0, 1, 12);
const DAY = 86_400_000;
const GIB = 1024 ** 3;
const kinds: Record<string, Kind> = standardKinds as never;
const kindOf = (id: string) => (Object.hasOwn(kinds, id) ? kinds[id] : undefined);
const item = (kind: string, id: string, more: Record<string, unknown>) =>
  ({ id, name: id, kind, from: [], seen: now, ...more }) as unknown as Item;

const machines = [
  item('machine', 'mini', {
    name: 'Mini PC',
    state: 'online',
    memoryUsed: 24 * GIB,
    memorySize: 32 * GIB,
    diskUsed: 200e9,
    diskSize: 1e12,
    temperature: 61,
    power: 20,
    bootedAt: now - 41 * DAY,
  }),
  item('machine', 'pi', {
    name: 'Pi 5',
    state: 'online',
    memoryUsed: 2 * GIB,
    memorySize: 8 * GIB,
    temperature: 48,
    power: 5,
    bootedAt: now - 3 * DAY,
  }),
  item('machine', 'nas', {
    name: 'NAS',
    state: 'offline',
    memoryUsed: 0,
    memorySize: 16 * GIB,
    power: 45,
    temperature: 85,
  }),
];
const apps = [
  item('app', 'jellyfin', {
    name: 'Jellyfin',
    state: 'running',
    machine: 'mini',
    restarts: 4,
    memory: 2.5 * GIB,
    cpu: 0.35,
    since: now - 40 * DAY,
  }),
  item('app', 'immich', {
    name: 'Immich',
    state: 'down',
    machine: 'mini',
    restarts: 9,
    memory: 3 * GIB,
    problem: 'Out of memory',
    since: now - 3_600_000,
  }),
  item('app', 'pihole', { name: 'Pi-hole', state: 'stopped', machine: 'pi', restarts: 0 }),
];
const names: Record<string, string> = { mini: 'Mini PC', pi: 'Pi 5', nas: 'NAS' };
const tools = {
  now,
  kindOf,
  nameOf: (_: string, id: string) => names[id],
  units: { temperature: 'celsius', currency: '€', energyPrice: 0.3 } as const,
};
const base: Recipe = { title: 'Test', reads: 'app.count', shows: ['number'], size: 'small' };
const read = (recipe: Partial<Recipe>, items: Item[], more = {}) => {
  const reading = readRecipe({ ...base, ...recipe }, items, { ...tools, ...more });
  if ('fault' in reading) throw new Error(reading.fault);
  return reading;
};
const ids = (reading: Reading) => reading.rows.map((row) => row.id);

describe('reading a recipe', () => {
  it('counts items that match a filter', () => {
    const reading = read({ filter: 'state is down or stopped' }, apps);
    expect(reading.value).toBe(2);
    expect(reading.headline).toEqual({ value: '2', unit: 'apps' });
    expect(reading.line).toBe('Immich, Pi-hole');
    expect(reading.tone).toBe('bad');
  });
  it('sorts numbers and writes them with a unit', () => {
    const reading = read({ reads: 'machine.temperature' }, machines);
    expect(ids(reading)).toEqual(['nas', 'mini', 'pi']);
    expect(say(reading.headline!)).toBe('85°C');
    expect(reading.tone).toBe('look');
    expect(ids(read({ reads: 'machine.temperature', sort: 'lowest' }, machines))).toEqual(['pi', 'mini', 'nas']);
  });
  it('follows the units of the home', () => {
    const reading = read({ reads: 'machine.temperature', filter: 'mini' }, machines, {
      units: { ...tools.units, temperature: 'fahrenheit' },
    });
    expect(say(reading.headline!)).toBe('142°F');
  });
  it('works out share, free space, cost and age', () => {
    expect(say(read({ reads: 'machine.memoryUsed.share' }, machines).headline!)).toBe('75%');
    expect(say(read({ reads: 'machine.memoryUsed.left', sort: 'lowest' }, machines).headline!)).toBe('6 GiB');
    expect(say(read({ reads: 'machine.power.cost' }, machines).headline!)).toBe('€9.85');
    expect(say(read({ reads: 'machine.bootedAt' }, machines).headline!)).toBe('41 days');
  });
  it('adds up or averages all rows', () => {
    const reading = read({ reads: 'machine.power', total: 'sum' }, machines);
    expect(say(reading.headline!)).toBe('70 W');
    expect(reading.line).toBe('3 machines');
    expect(say(read({ reads: 'machine.power', total: 'mean' }, machines).headline!)).toBe('23.3 W');
  });
  it('puts what no source can see last and leaves it out of every total', () => {
    const old = machines.map((one) => (one.id === 'nas' ? { ...one, lost: now } : one));
    const hottest = read({ reads: 'machine.temperature' }, old);
    expect(ids(hottest)).toEqual(['mini', 'pi', 'nas']);
    expect(hottest.rows[2]).toMatchObject({ id: 'nas', lost: now });
    expect(hottest.rows[2]).not.toHaveProperty('tone');
    expect(hottest.line).toBe('Mini PC');
    expect(read({ reads: 'machine.power', total: 'sum' }, old).line).toBe('2 machines');
    expect(
      read(
        { reads: 'machine.temperature' },
        old.map((one) => ({ ...one, lost: now })),
      ).headline,
    ).toBeNull();
  });
  it('reads increases and growth from history', () => {
    const past = (id: string) =>
      id === 'immich'
        ? ([
            [now - 3000, 2],
            [now - 2000, 5],
            [now - 1500, null],
            [now - 1000, 1],
          ] as const)
        : ([
            [now - 3000, 1],
            [now, 1],
          ] as const);
    const restarts = read({ reads: 'app.restarts' }, apps, { past });
    expect(restarts.rows[0]).toMatchObject({ id: 'immich', value: 4 });
    const grows = (_: string) => Array.from({ length: 31 }, (_, i) => [now - (30 - i) * DAY, 170e9 + i * 1e9] as const);
    const full = read({ reads: 'machine.diskUsed.full' }, machines, { past: grows });
    expect(ids(full)).toEqual(['mini']);
    expect(say(full.headline!)).toBe('2.2 years');
  });
  it('shows words in a list', () => {
    const reading = read({ reads: 'app.state', shows: ['list'], size: 'medium' }, apps);
    expect(reading.rows.map((row) => row.says.value)).toEqual(['Down', 'Running', 'Stopped']);
  });
  it('acts on all counted items and else on the first one', () => {
    expect(targetsOf(base, read({ filter: 'state is down' }, apps))).toEqual(['immich']);
    const hot = { ...base, reads: 'machine.temperature' };
    expect(targetsOf(hot, read(hot, machines))).toEqual(['nas']);
  });
  it('tells what is wrong with a source', () => {
    expect(readRecipe({ ...base, reads: 'pod.cpu' }, [], tools)).toEqual({ fault: '"pod" is not a source' });
    expect(readRecipe({ ...base, reads: 'machine.heat' }, [], tools)).toHaveProperty(
      'fault',
      expect.stringContaining('Use count or: state'),
    );
    expect(readRecipe({ ...base, reads: 'machine.uuid' }, [], tools)).toHaveProperty('fault');
  });
});

describe('filters', () => {
  const match = (filter: string, list = apps) => {
    const parsed = parseFilter(filter, kinds[list[0]!.kind]!);
    if (!parsed.ok) throw new Error(parsed.fault);
    return list.filter((one) => parsed.test(one, tools)).map((one) => one.id);
  };
  it.each([
    ['memory > 2.6 GiB', ['immich']],
    ['machine is Mini PC and state is running', ['jellyfin']],
    ['machine is not mini', ['pihole']],
    ['since older than 7d', ['jellyfin']],
    ['since newer than 2h', ['immich']],
    ['problem has memory', ['immich']],
    ['problem is empty', ['jellyfin', 'pihole']],
    ['name is "Pi-hole"', ['pihole']],
    ['cpu >= 30%', ['jellyfin']],
    ['pi 5', ['pihole']],
  ])('%s', (filter, expected) => expect(match(filter)).toEqual(expected));
  it('compares a share', () => expect(match('memoryUsed > 70%', machines)).toEqual(['mini']));
  it.each([
    ['state is broken', 'is not a state'],
    ['color is red', 'is not a field'],
    ['memory > many', 'does not fit memory'],
    ['state > 3', 'is not a number'],
    ['memory older than 3d', 'is not a time'],
    ['uuid is 1', 'is not a field'],
  ])('refuses %s', (filter, fault) => {
    const kind = filter.startsWith('uuid') ? 'machine' : 'app';
    expect(parseFilter(filter, kinds[kind]!)).toMatchObject({ ok: false, fault: expect.stringContaining(fault) });
  });
  it('reads amounts', () => {
    expect(parseAmount('1.5 GB', { type: 'bytes' })).toEqual({ value: 1.5e9 });
    expect(parseAmount('100 Mbit/s', { type: 'rate' })).toEqual({ value: 12.5e6 });
    expect(spanOf('2 weeks')).toBe(14 * DAY);
    expect(spanOf('soon')).toBeUndefined();
    expect(spanOf('3 constructor')).toBeUndefined();
  });
});

describe('house rules', () => {
  const actionOf = (kind: string, action: string) => kind === 'app' && action === 'stop';
  const faults = (recipe: Record<string, unknown>) =>
    faultsOf(checkRecipe({ ...base, ...recipe }, { kindOf, actionOf }).checks);
  it('accepts good recipes', () => {
    expect(faults({})).toEqual([]);
    expect(faults({ title: 'Hottest', reads: 'machine.temperature', shows: ['number', 'line', 'bars'] })).toEqual([]);
    expect(faults({ reads: 'app.state', shows: ['list'], size: 'large' })).toEqual([]);
    expect(faults({ shows: ['number', 'button'], action: 'stop', filter: 'since older than 30d' })).toEqual([]);
  });
  it.each([
    ['two purposes', { shows: ['number', 'list'], size: 'medium' }, 'not both'],
    ['a word as a number', { reads: 'app.state' }, 'app.count'],
    ['an unknown part', { shows: ['pie'] }, 'not a component'],
    ['two charts', { shows: ['number', 'bars', 'meter'] }, 'one of bars'],
    ['a graph without history', { shows: ['number', 'graph'], reads: 'app.ready' }, 'no history'],
    ['a small list', { shows: ['list'] }, 'medium or large'],
    ['a large number', { size: 'large' }, 'small or medium'],
    ['a long title', { title: 'Temperature of machines' }, '13 is the most'],
    ['a personal title', { title: 'My apps' }, 'noun'],
    ['a color', { color: 'red' }, 'same look'],
    ['a hidden field', { reads: 'machine.machineId' }, 'not a field'],
    ['a bad filter', { filter: 'state is fine' }, 'not a state'],
    ['a bad period', { period: 'long' }, 'period'],
    ['an unknown action', { shows: ['number', 'button'], action: 'explode', filter: 'state is down' }, 'not an action'],
    ['a button for everything', { shows: ['number', 'button'], action: 'stop' }, 'needs a filter'],
  ])('refuses %s', (_, recipe, fault) => expect(faults(recipe).join(' ')).toContain(fault));
  it('has eight rules', () => expect(checkRecipe({}, { kindOf }).checks).toHaveLength(8));
});
