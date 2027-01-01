import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Who } from '../../src/core.ts';
import { DAY, HOUR, MINUTE } from '../../src/series/grid.ts';
import { createSeries } from '../../src/series/index.ts';
import { fakeCore } from '../fake-core.ts';

const START = Date.UTC(2026, 10, 2, 23);
const who = { me: { id: 'alex', name: 'Alex', apps: null } } as unknown as Who;
const signal = new AbortController().signal;

beforeEach(() => vi.useFakeTimers({ now: START }));
afterEach(() => vi.useRealTimers());

const setup = () => {
  const core = fakeCore();
  const series = createSeries(core);
  series.module.start!(core);
  core.put('machine', [{ id: 'mini' }]);
  core.put('app', [{ id: 'immich' }]);
  return { core, series };
};

describe('series part', () => {
  it('stores samples from the bus and answers the site', async () => {
    const { core } = setup();
    for (let i = 0; i < 60; i++)
      core.bus.emit('samples', {
        time: START + i * MINUTE,
        list: [{ kind: 'machine', id: 'mini', field: 'cpu', value: i }],
      });
    vi.setSystemTime(START + HOUR);
    const of = [
      { kind: 'machine', id: 'mini', field: 'cpu' },
      { kind: 'machine', id: 'gone', field: 'cpu' },
    ];
    const answer = await core.handlers['series.read']!({ of, from: START, points: 60 }, who, signal);
    expect(answer[0]!.points.at(-1)![1]).toBe(59);
    expect(answer[1]!.points).toEqual([]);
  });

  it('hides what a person may not see', async () => {
    const { core } = setup();
    core.access.sees = () => false;
    core.bus.emit('samples', { time: START, list: [{ kind: 'machine', id: 'mini', field: 'cpu', value: 4 }] });
    const of = [{ kind: 'machine', id: 'mini', field: 'cpu' }];
    const [answer] = await core.handlers['series.read']!({ of, from: START - HOUR, points: 60 }, who, signal);
    expect(answer!.points).toEqual([]);
  });

  it('joins older points from a plugin and asks only once', async () => {
    const { core, series } = setup();
    core.plugins.able = (_kind, _id, ability) =>
      ability === 'history' ? { plugin: 'proxmox', connection: 'pve', id: '100' } : undefined;
    core.answer('history.read', ({ from, to, step }: { from: number; to: number; step: number }) =>
      Array.from({ length: (to - from) / step }, (_, i) => [from + i * step, 7]),
    );
    for (let i = 0; i < 60; i++)
      series.add(START + i * MINUTE, [{ kind: 'machine', id: 'mini', field: 'cpu', value: 20 }]);
    const of = [{ kind: 'machine', id: 'mini', field: 'cpu' }];
    const [answer] = await series.read(of, START - 23 * HOUR, START + HOUR, 144);
    await series.read(of, START - 23 * HOUR, START + HOUR, 144);
    expect(answer!.points.every(([, value]) => value !== null)).toBe(true);
    expect(answer!.points[3]![1]).toBe(7);
    expect(answer!.points.at(-2)![1]).toBe(20);
    expect(core.calls).toHaveLength(1);
  });

  it('gives uptime and counted things per day of the time zone', () => {
    const { series } = setup();
    for (let time = START; time < START + 3 * DAY; time += MINUTE) {
      const down = time >= START + DAY && time < START + DAY + 6 * HOUR;
      series.add(time, [{ kind: 'check', id: 'immich', field: 'up', value: down ? 0 : 100 }]);
    }
    series.count({ kind: 'repo', id: 'site', field: 'changes' }, 1, START + HOUR);
    series.count({ kind: 'repo', id: 'site', field: 'changes' }, 2, START + 23 * HOUR);
    series.count({ kind: 'repo', id: 'site', field: 'changes' }, 4, START + 25 * HOUR);
    const [up, changes] = series.sums(
      [
        { kind: 'check', id: 'immich', field: 'up' },
        { kind: 'repo', id: 'site', field: 'changes' },
      ],
      START,
      START + 3 * DAY,
      'day',
    );
    expect(up!.list.map(({ mean }) => mean)).toEqual([100, 75, 100]);
    expect(changes!.list.map(({ sum }) => sum)).toEqual([3, 4, null]);
  });

  it('adds the past of a plugin to the sums, without counting anything twice', async () => {
    const { core, series } = setup();
    core.put('powerMeter', [{ id: 'rack' }]);
    core.plugins.able = (_kind, _id, ability) =>
      ability === 'history' ? { plugin: 'demo', connection: 'demo', id: 'x' } : undefined;
    core.answer(
      'history.read',
      ({ field, from, to, step }: { field: string; from: number; to: number; step: number }) =>
        Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => {
          const time = from + i * step;
          return [time, field === 'power' ? 60 : ((time - START) / HOUR + 1000) * 2];
        }),
    );
    for (let time = START; time <= START + 6 * HOUR; time += MINUTE)
      series.add(time, [
        { kind: 'powerMeter', id: 'rack', field: 'power', value: 120 },
        { kind: 'app', id: 'immich', field: 'restarts', value: ((time - START) / HOUR + 1000) * 2 },
      ]);
    const of = [
      { kind: 'powerMeter', id: 'rack', field: 'power' },
      { kind: 'app', id: 'immich', field: 'restarts' },
    ];
    const ask = { of, from: START - 2 * DAY, to: START + 6 * HOUR, by: 'day' as const };
    const [power, restarts] = await core.handlers['series.sums']!(ask, who, signal);
    expect(power!.list.map(({ sum, mean }) => [sum, mean])).toEqual([
      [60 * 24, 60],
      [60 * 24, 60],
      [120 * 6, 120],
    ]);
    const counts = restarts!.list.map(({ sum }) => Math.round(sum!));
    expect(counts.slice(0, 2)).toEqual([48, 48]);
    expect(Math.abs(counts[2]! - 12)).toBeLessThanOrEqual(1);
    await core.handlers['series.sums']!(ask, who, signal);
    expect(core.calls).toHaveLength(2);
  });

  it('spreads coarse points and keeps real gaps empty', async () => {
    const { core } = setup();
    core.plugins.able = () => ({ plugin: 'proxmox', connection: 'pve', id: '1' });
    const at = (hours: number) => START + hours * HOUR;
    core.answer('history.read', () => [0, 6, 12, 48, 54].map((hours) => [at(hours), 40]));
    const ask = { of: [{ kind: 'machine', id: 'mini', field: 'cpu' }], from: START, to: at(72), by: 'day' as const };
    const [cpu] = await core.handlers['series.sums']!(ask, who, signal);
    expect(cpu!.list.map(({ sum, mean }) => [sum, mean])).toEqual([
      [40 * 18, 40],
      [null, null],
      [40 * 12, 40],
    ]);
  });

  it('passes a query to the metrics source and fills the same grid', async () => {
    const { core } = setup();
    await expect(
      core.handlers['metrics.query']!({ query: 'up', from: START - HOUR, points: 60 }, who, signal),
    ).rejects.toThrow('No metrics source is connected');
    core.plugins.providers = () => [{ plugin: 'prometheus', connection: 'prom' }];
    core.answer('metrics.query', ({ from, to, step }: { from: number; to: number; step: number }) => [
      { name: 'up', labels: {}, points: Array.from({ length: (to - from) / step }, (_, i) => [from + i * step, i]) },
    ]);
    const [line] = await core.handlers['metrics.query']!({ query: 'up', from: START - HOUR, points: 60 }, who, signal);
    expect(line!.points).toHaveLength(60);
    expect(line!.points[10]).toEqual([START - HOUR + 10 * MINUTE, 10]);
  });
});
