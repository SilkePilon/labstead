import { describe, expect, it } from 'vitest';
import {
  average,
  costOf,
  emptyIn,
  energyOf,
  exposure,
  failover,
  forecastOf,
  growth,
  increase,
  increasePer,
  labTotals,
  lifeEnd,
  nextSize,
  obstacle,
  type Point,
  powerParts,
  powerTotal,
  quietestHour,
  recommendedMemory,
  share,
  slope,
  tolerated,
  warningTime,
  worstAppState,
  worstTone,
} from '../src/derive.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MIB = 1024 ** 2;
const GIB = 1024 ** 3;
const line = (count: number, step: number, value: (i: number) => number): Point[] =>
  Array.from({ length: count }, (_, i) => [i * step, value(i)] as const);

describe('counters', () => {
  it('adds the rises and counts a fall as a new start from 0', () => {
    const points = [10, 15, 15, 3, 7].map((value, i) => [i, value] as const);
    expect(increase(points)).toBe(5 + 0 + 3 + 4);
  });
  it('is 0 without two values and skips gaps', () => {
    expect(increase([])).toBe(0);
    expect(increase([[0, 99]])).toBe(0);
    expect(
      increase([
        [0, 1],
        [1, Number.NaN],
        [2, 4],
      ]),
    ).toBe(3);
  });
  it('splits the increase and keeps empty periods apart from 0', () => {
    const points: Point[] = [
      [0, 5],
      [10, 8],
      [15, 8],
      [35, 2],
    ];
    expect(increasePer(points, 10, 10, 3)).toEqual([3, null, 2]);
  });
});

describe('growth', () => {
  it('finds the slope and the time until full', () => {
    const points = line(30, DAY, (i) => 100 + i * 2);
    expect(slope(points)! * DAY).toBeCloseTo(2);
    const result = growth(points, 198)!;
    expect(result.perDay).toBeCloseTo(2);
    expect(result.fullIn! / DAY).toBeCloseTo(20);
  });
  it('gives no time without growth, far away or when it shrinks', () => {
    expect(
      growth(
        line(30, DAY, () => 50),
        100,
      ),
    ).toEqual({ perDay: 0 });
    expect(
      growth(
        line(30, DAY, (i) => 50 - i),
        100,
      )?.fullIn,
    ).toBeUndefined();
    expect(
      growth(
        line(30, DAY, (i) => i),
        1e9,
      )?.fullIn,
    ).toBeUndefined();
  });
  it('waits for a day of data and knows when it is full', () => {
    expect(
      growth(
        line(10, MINUTE, (i) => i),
        100,
      ),
    ).toBeUndefined();
    expect(
      growth(
        line(10, DAY, () => 100),
        100,
      )?.fullIn,
    ).toBe(0);
    expect(
      slope([
        [5, 1],
        [5, 2],
      ]),
    ).toBeUndefined();
  });
  it('tells when the life of a disk ends', () => {
    expect(emptyIn(line(101, DAY, (i) => 100 - i * 0.1))! / DAY).toBeCloseTo(900);
    expect(emptyIn(line(30, DAY, (i) => 100 - i))).toBeUndefined();
    expect(emptyIn(line(101, DAY, () => 97))).toBeUndefined();
  });
});

const host = {
  state: 'online',
  cpu: 50,
  threads: 12,
  memoryUsed: 20,
  memorySize: 32,
  diskUsed: 5,
  diskSize: 10,
} as const;
describe('totals of a lab', () => {
  it('leaves out machines that run on another known machine', () => {
    const totals = labTotals([
      { id: 'hypervisor', ...host },
      { id: 'vm', host: 'hypervisor', ...host },
      { id: 'inner', host: 'vm', ...host },
      { id: 'board', ...host, cpu: 10, threads: 4, diskUsed: undefined },
    ]);
    expect(totals).toMatchObject({ machines: 2, threads: 16, cpu: 40, memoryUsed: 40, memorySize: 64, diskSize: 10 });
  });
  it('counts a rented server, skips what is offline and survives a loop', () => {
    expect(labTotals([{ id: 'vps', host: 'unknown', ...host }]).machines).toBe(1);
    expect(
      labTotals([
        { id: 'a', ...host, state: 'offline' },
        { id: 'vm', host: 'a', ...host },
      ]).machines,
    ).toBe(1);
    expect(
      labTotals([
        { id: 'a', host: 'b', ...host },
        { id: 'b', host: 'a', ...host },
      ]).machines,
    ).toBe(2);
    expect(labTotals([]).cpu).toBeUndefined();
    const seen = { id: 'a', state: 'online' as const, memoryUsed: 1, memorySize: 2 };
    expect(labTotals([seen, { ...seen, id: 'b', lost: 5 }])).toMatchObject({ machines: 1, memorySize: 2 });
  });
});

describe('the worst of a list', () => {
  it('ranks states, tones and exposure', () => {
    expect(worstAppState(['running', 'stopped', 'starting'])).toBe('starting');
    expect(worstAppState(['running', 'stopped'])).toBe('running');
    expect(worstAppState([])).toBeUndefined();
    expect(worstTone(['ok', 'look', 'busy'])).toBe('look');
    expect(
      exposure([
        { state: 'running', reach: 'private' },
        { state: 'down', reach: 'public' },
      ]),
    ).toBe('public');
    expect(
      exposure([
        { state: 'running', reach: 'local' },
        { state: 'stopped', reach: 'public' },
      ]),
    ).toBe('local');
    expect(exposure([])).toBeUndefined();
    expect(exposure([{ state: 'running', reach: 'local' }, { state: 'running' }])).toBeUndefined();
    expect(exposure([{ state: 'running', reach: 'public' }, { state: 'running' }])).toBe('public');
  });
});

const box = (id: string, used: number, more = {}) =>
  ({
    id,
    state: 'online',
    arch: 'amd64',
    platform: 'cluster',
    memoryUsed: used * GIB,
    memorySize: 16 * GIB,
    ...more,
  }) as const;
describe('can this machine run this app', () => {
  const target = box('mini', 8);
  it('names the first reason', () => {
    expect(obstacle([{ memoryLimit: 2 * GIB }], target)).toBeUndefined();
    expect(obstacle([{ memoryLimit: 9 * GIB }], target)).toBe('memory');
    expect(obstacle([{ memoryLimit: 9 * GIB, memoryReserved: GIB }], target)).toBeUndefined();
    expect(obstacle([{ archs: ['linux/arm64'] }], target)).toBe('arch');
    expect(obstacle([{ archs: ['amd64', 'arm64'] }, { archs: ['arm64'] }], target)).toBe('arch');
    expect(obstacle([{ archs: ['linux/arm/v7'] }], box('pi', 1, { arch: 'arm' }))).toBeUndefined();
    expect(obstacle([{}], { ...target, state: 'offline' })).toBe('offline');
    expect(obstacle([{}], { ...target, takesApps: false })).toBe('paused');
  });
  it('only asks for devices that are plugged into the current machine', () => {
    const now = box('nas', 1, { plugged: [{ name: 'Zigbee stick', path: '/dev/ttyUSB0', id: '10c4:ea60' }] });
    expect(obstacle([{ devices: ['/dev/ttyUSB0'] }], target, now)).toBe('device');
    expect(obstacle([{ devices: ['/dev/dri'] }], target, now)).toBeUndefined();
    const twin = box('pi', 1, { plugged: [{ name: 'Stick', path: '/dev/ttyACM0', id: '10c4:ea60' }] });
    expect(obstacle([{ devices: ['/dev/ttyUSB0'] }], twin, now)).toBeUndefined();
    expect(obstacle([{ devices: ['/dev/ttyUSB0'], memoryLimit: 99 * GIB }], now, now)).toBeUndefined();
  });
});

describe('failover', () => {
  const platforms = [{ id: 'cluster', shared: true }, { id: 'engine' }];
  const run = (id: string, machine: string, memory: number, more = {}) =>
    ({ id, machine, state: 'running', memory: memory * GIB, ...more }) as const;
  it('moves the largest first to the emptiest machine', () => {
    const result = failover('a', {
      platforms,
      machines: [box('a', 8), box('b', 4), box('c', 6)],
      parts: [run('small', 'a', 1), run('big', 'a', 4), run('other', 'b', 1)],
    });
    expect(result.moves).toEqual([
      { part: 'big', to: 'b' },
      { part: 'small', to: 'c' },
    ]);
    expect(result.memory).toEqual({ b: 50, c: 43.75 });
  });
  it('keeps apps with a copy and ignores parts that run everywhere', () => {
    const result = failover('a', {
      platforms,
      machines: [box('a', 8), box('b', 4)],
      parts: [
        run('web-1', 'a', 1, { app: 'web', image: 'web' }),
        run('web-2', 'b', 1, { app: 'web', image: 'web' }),
        run('database', 'a', 1, { app: 'web', image: 'postgres' }),
        run('agent', 'a', 1, { everywhere: true }),
      ],
    });
    expect(result).toMatchObject({ kept: ['web-1'], moves: [{ part: 'database', to: 'b' }], lost: [] });
  });
  it('loses what has nowhere to go, also from machines inside the lost one', () => {
    const result = failover('a', {
      platforms,
      machines: [box('a', 8, { platform: 'engine' }), box('vm', 2, { host: 'a' }), box('b', 15)],
      parts: [run('single', 'a', 1), run('inside', 'vm', 2), run('tiny', 'vm', 0.5)],
    });
    expect(result.lost).toEqual(['inside', 'single']);
    expect(result.moves).toEqual([{ part: 'tiny', to: 'b' }]);
    expect(Object.keys(result.memory)).toEqual(['b']);
  });
});

describe('how many machines can fail', () => {
  const platforms = [{ id: 'cluster', shared: true }];
  const nodes = (count: number, more = (_: number) => ({})) =>
    Array.from({ length: count }, (_, i) => box(`n${i}`, 2, more(i)));
  const parts = [{ id: 'web', machine: 'n0', state: 'running', memory: GIB }] as const;
  it('needs room and a majority of the control plane', () => {
    expect(tolerated({ platforms, parts, machines: nodes(4) })).toBe(2);
    expect(tolerated({ platforms, parts, machines: nodes(4, (i) => (i < 3 ? { role: 'Control plane' } : {})) })).toBe(
      1,
    );
    expect(tolerated({ platforms, parts, machines: nodes(4, (i) => (i < 1 ? { role: 'Control plane' } : {})) })).toBe(
      0,
    );
    expect(tolerated({ platforms, parts, machines: nodes(2, () => ({ memoryUsed: 15.5 * GIB })) })).toBe(0);
    expect(tolerated({ platforms: [{ id: 'cluster' }], parts, machines: nodes(3) })).toBe(0);
    expect(tolerated({ platforms, parts, machines: nodes(1) })).toBe(0);
  });
});

describe('life and size', () => {
  it('reads the end of a disk from its history, else from its hours', () => {
    expect(lifeEnd({ lifeLeft: 80, runtime: 200 * DAY })! / DAY).toBeCloseTo(800);
    expect(
      lifeEnd(
        { lifeLeft: 90 },
        line(101, DAY, (i) => 100 - i * 0.1),
      )! / DAY,
    ).toBeCloseTo(900);
    expect(lifeEnd({ lifeLeft: 100, runtime: 200 * DAY })).toBeUndefined();
    expect(lifeEnd({ lifeLeft: 80 })).toBeUndefined();
  });
  it('proposes a round size with room', () => {
    expect(nextSize(5e9)).toBe(8e9);
    expect(nextSize(60e9, 52e9)).toBe(90e9);
    expect(nextSize(412e9, 400e9)).toBe(700e9);
    expect(nextSize(1e12)).toBe(1.5e12);
  });
});

describe('memory advice', () => {
  it('adds a quarter and rounds up to a step', () => {
    expect(recommendedMemory(10 * MIB)).toBe(64 * MIB);
    expect(recommendedMemory(400 * MIB)).toBe(512 * MIB);
    expect(recommendedMemory(2290 * MIB)).toBe(3 * GIB);
    expect(recommendedMemory(6000 * MIB)).toBe(7.5 * GIB);
  });
});

describe('power and cost', () => {
  const meter = (id: string, power: number, more = {}) => ({ id, power, measures: 'other', ...more }) as const;
  it('prefers the meter of the whole lab and never counts twice', () => {
    expect(powerTotal([meter('all', 90, { measures: 'total' }), meter('nas', 30)])).toBe(90);
    expect(powerTotal([meter('strip', 50), meter('nas', 30, { within: 'strip' }), meter('router', 10)])).toBe(60);
    expect(powerTotal([meter('nas', 30, { within: 'gone' })])).toBe(30);
  });
  it('falls back to the machines', () => {
    expect(powerTotal([], [{ id: 'a', power: 20 }, { id: 'vm', host: 'a', power: 5 }, { id: 'b' }])).toBe(20);
    expect(powerTotal([])).toBeUndefined();
  });
  it('adds machines that no meter covers', () => {
    const machines = [
      { id: 'a', power: 20 },
      { id: 'nas', power: 30 },
    ];
    expect(powerTotal([meter('plug', 33, { measures: 'storage', machine: 'nas' })], machines)).toBe(53);
    expect(powerTotal([meter('strip', 60, { measures: 'machine' })], machines)).toBe(60);
    expect(powerTotal([], [], [{ id: 'ups', power: 75 }])).toBe(75);
  });
  it('splits the total into parts that add up', () => {
    const named = (id: string, power: number, more = {}) => ({ ...meter(id, power, more), name: id });
    const machines = [
      { id: 'mini', name: 'Mini', power: 17 },
      { id: 'nas', name: 'NAS', shape: 'nas' as const, power: 25 },
    ];
    const meters = [
      named('all', 90, { measures: 'total' }),
      named('plug', 30, { measures: 'machine', machine: 'nas', within: 'all' }),
      named('switch', 14, { measures: 'network', within: 'all' }),
    ];
    const parts = powerParts(meters, machines);
    expect(parts.map(({ name, power, group }) => [name, power, group])).toEqual([
      ['plug', 30, 'storage'],
      ['switch', 14, 'network'],
      ['Mini', 17, 'machine'],
      ['Other', 29, 'other'],
    ]);
    expect(powerParts([], machines).map((part) => part.group)).toEqual(['machine', 'storage']);
    expect(powerParts([named('a', 5, { within: 'b' }), named('b', 5, { within: 'a' })])).toEqual([]);
  });
  it('turns watts into kilowatt hours without filling gaps', () => {
    const hour = line(13, 5 * MINUTE, () => 1000);
    expect(energyOf(hour)).toBeCloseTo(1);
    expect(energyOf([...hour, [5 * HOUR, 1000]])).toBeCloseTo(1);
    expect(costOf(2, 0.25)).toBe(0.5);
    expect(forecastOf(10, 0, 10, 30)).toBe(30);
    expect(forecastOf(10, 0, 0, 30)).toBeUndefined();
    expect(forecastOf(10, 0, 40, 30)).toBe(10);
  });
});

describe('quietest hour', () => {
  const busy = (hour: number) => (hour === 4 ? 1 : 10);
  let total = 0;
  const points: Point[] = [[0, 0]];
  for (let i = 0; i < 14 * 24; i++) points.push([i * HOUR + 30 * MINUTE, (total += busy(i % 24))]);
  it('compares the mean of every hour of the day', () => {
    expect(quietestHour(points)).toMatchObject({ hour: 4 });
    expect(quietestHour(points)?.perHour[5]).toBe(10);
  });
  it('follows the time zone of the lab', () => {
    expect(quietestHour(points, (time) => (Math.floor(time / HOUR) + 2) % 24)?.hour).toBe(6);
  });
  it('ignores hours without data', () => {
    expect(quietestHour([])).toBeUndefined();
    expect(quietestHour(points.slice(0, 3))?.perHour.filter((v) => v !== null)).toEqual([10, 10]);
  });
});

it('handles shares and means of incomplete data', () => {
  expect(share(1, 4)).toBe(25);
  expect(share(1, 0)).toBeUndefined();
  expect(share(undefined, 4)).toBeUndefined();
  expect(
    average([
      [0, 100],
      [1, Number.NaN],
      [2, 0],
    ]),
  ).toBe(50);
  expect(average([])).toBeUndefined();
});

it('warns about short lives in their last quarter', () => {
  expect(warningTime(14, undefined, 100)).toBe(14);
  expect(warningTime(14, 0, 90)).toBe(14);
  expect(warningTime(14, 0, 12)).toBe(3);
});
