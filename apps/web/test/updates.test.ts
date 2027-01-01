import type { Past, UpdateStep, Waiting } from '@labstead/protocol';
import { describe, expect, it } from 'vitest';
import { makeFormat } from '../src/format/format.ts';
import { daysOf } from '../src/updates/past-days.ts';
import { planOf } from '../src/updates/plan.ts';
import { typicalDay } from '../src/updates/requests.ts';
import { stageOf } from '../src/updates/stage.ts';
import {
  between,
  doingOf,
  downText,
  fromWall,
  lastText,
  nextAt,
  toWall,
  typeText,
  whenText,
} from '../src/updates/words.ts';

const NOW = Date.UTC(2027, 0, 1, 20, 40);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const units = {
  temperature: 'celsius',
  clock: 24,
  currency: '€',
  energyPrice: 0.3,
  timeZone: 'Europe/Amsterdam',
} as const;
const format = makeFormat(units, () => NOW);
const waiting = (id: string, more: Partial<Waiting> = {}): Waiting => ({
  id,
  tracked: id,
  target: { kind: 'app', id, name: id },
  type: 'app',
  installed: '1.0.0',
  available: '1.0.1',
  releasedAt: null,
  state: 'ready',
  grade: 'ok',
  needs: [],
  verdict: 'All checks passed',
  checks: [],
  notes: null,
  machines: [],
  affects: [],
  downtime: { expected: null, last: [] },
  files: [],
  takes: null,
  plannedAt: null,
  steps: [],
  undo: true,
  ...more,
});

describe('words about updates', () => {
  it('says how long the last updates took', () => {
    expect(between([0, 0, 15_000], format)).toBe('0 to 15 seconds');
    expect(between([60_000, 75_000, 60_000], format)).toBe('about 1 minute');
    expect(between([60_000, 2_880_000], format)).toBe('1 to 48 minutes');
    expect(between([0, 0], format)).toBe('no downtime');
  });
  it('never claims a downtime that was not measured', () => {
    expect(downText({ expected: null, last: [] }, format)).toBe('Downtime not measured yet');
    expect(lastText({ expected: null, last: [] }, format)).toBe('Measured during the first update');
    expect(downText({ expected: 0, last: [0] }, format)).toBe('No downtime');
    expect(downText({ expected: 30_000, last: [] }, format)).toBe('Less than 1 minute of downtime');
    expect(downText({ expected: 120_000, last: [] }, format)).toBe('About 2 minutes of downtime');
  });
  it('says when an update is installed', () => {
    expect(whenText({ plannedAt: NOW + 2 * HOUR, planned: 'rule' }, NOW, format)).toBe('23:40');
    expect(whenText({ plannedAt: NOW + 2.5 * DAY, planned: 'rule' }, NOW, format)).toBe('In 3 days');
    expect(whenText({ plannedAt: null, planned: 'idle' }, NOW, format)).toBe('On idle');
    expect(whenText({ plannedAt: null }, NOW, format)).toBeUndefined();
  });
  it('names the kind of release', () => {
    expect(typeText({ type: 'app', size: 'patch' }, format)).toBe('Patch release');
    expect(
      typeText({ type: 'packages', size: 'packages', packages: [{ name: 'curl', available: '8.18' }] }, format),
    ).toBe('1 package');
    expect(typeText({ type: 'firmware', size: 'minor' }, format)).toBe('Firmware');
  });
  it('reads and writes times in the time zone of the home', () => {
    expect(toWall(NOW, 'Europe/Amsterdam')).toBe('2027-01-01T21:40');
    expect(fromWall('2027-01-01T21:40', 'Europe/Amsterdam')).toBe(NOW);
    expect(fromWall('2027-07-01T03:00', 'America/New_York')).toBe(Date.UTC(2027, 6, 1, 7));
    expect(nextAt('03:00', NOW, 'Europe/Amsterdam')).toBe(Date.UTC(2027, 0, 2, 2));
    expect(nextAt('22:00', NOW, 'Europe/Amsterdam')).toBe(Date.UTC(2027, 0, 1, 21));
  });
});

describe('steps of an install', () => {
  const steps = (...states: UpdateStep['state'][]): UpdateStep[] =>
    (['write', 'install', 'start', 'verify'] as const).map((id, i) => ({
      id,
      icon: 'check',
      name: ['File changed', 'Downloaded', 'Started', 'Verified'][i]!,
      state: states[i]!,
    }));
  it('finds the step that runs', () => {
    expect(stageOf(steps('done', 'busy', 'waiting', 'waiting'))).toBe(1);
    expect(stageOf(steps('done', 'done', 'done', 'done'))).toBe(4);
    expect(stageOf(steps('waiting', 'waiting', 'waiting', 'waiting'))).toBe(-1);
    expect(doingOf(steps('done', 'busy', 'waiting', 'waiting'))).toBe('Downloading…');
    expect(doingOf(steps('waiting', 'waiting', 'waiting', 'waiting'))).toBe('Waiting…');
  });
});

describe('the list of updates', () => {
  it('sorts by state, security first', () => {
    const plan = planOf([
      waiting('z', { state: 'skipped' }),
      waiting('b', { state: 'review', grade: 'look' }),
      waiting('c', { state: 'review', grade: 'look', needs: ['security'] }),
      waiting('later', { state: 'scheduled', plannedAt: NOW + DAY }),
      waiting('soon', { state: 'scheduled', plannedAt: NOW }),
      waiting('a', { state: 'installing' }),
      waiting('broken', { state: 'failed' }),
    ]);
    expect(plan.all.map(({ id }) => id)).toEqual(['a', 'broken', 'c', 'b', 'soon', 'later', 'z']);
    expect(plan.ready.map(({ id }) => id)).toEqual(['soon', 'later']);
  });
  it('counts installs per day in the time zone of the home', () => {
    const past = (endedAt: number, state: Past['state'], problem?: string) => ({ endedAt, state, problem }) as Past;
    const days = daysOf(
      [
        past(NOW, 'installed'),
        past(NOW - DAY, 'failed'),
        past(NOW - DAY, 'rolledBack', '3 restarts'),
        past(NOW - 40 * DAY, 'installed'),
      ],
      format,
    );
    expect(days).toHaveLength(30);
    expect(days.at(-1)).toEqual({ good: 1, bad: 0 });
    expect(days.at(-2)).toEqual({ good: 0, bad: 2 });
  });
});

describe('typical requests', () => {
  const hourOf = (time: number) => new Date(time).getUTCHours();
  const buckets = (days: number) =>
    Array.from({ length: days * 24 }, (_, i) => {
      const time = Math.floor(NOW / HOUR) * HOUR - (days * 24 - i) * HOUR;
      return { time, sum: hourOf(time) === 4 ? 2 : 50 };
    });
  it('finds the quietest hour', () => {
    const found = typicalDay(buckets(3), hourOf, NOW)!;
    expect(hourOf(found.quiet)).toBe(4);
    expect(found.values).toHaveLength(25);
    expect(found.peak).toBe(50);
  });
  it('adds up several addresses of one app', () => {
    expect(typicalDay([...buckets(2), ...buckets(2)], hourOf, NOW)!.peak).toBe(100);
  });
  it('shows nothing without a full day', () => {
    expect(typicalDay(buckets(1).slice(3), hourOf, NOW)).toBeNull();
    expect(typicalDay([], hourOf, NOW)).toBeNull();
  });
});
