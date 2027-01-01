import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDb } from '../../src/db/index.ts';
import { Chart } from '../../src/series/chart.ts';
import { DAY, HOUR, MINUTE, SECOND } from '../../src/series/grid.ts';
import { HistoryStore, migrations } from '../../src/series/store.ts';

const START = Date.UTC(2026, 8, 1);
const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true });
});
const file = () => {
  const folder = mkdtempSync(join(tmpdir(), 'labstead-series-'));
  folders.push(folder);
  return join(folder, 'test.db');
};
const open = (path = ':memory:', keep = 730) => {
  const db = openDb(path);
  db.migrate(migrations);
  return { db, store: new HistoryStore(db, { isCounter: (_, field) => field === 'restarts', keepOf: () => keep }) };
};
const cpu = { kind: 'machine', id: 'mini', field: 'cpu' };
const work = (store: HistoryStore, now: number) => {
  for (const _ of store.chores(now));
};
const run = (
  store: HistoryStore,
  from: number,
  to: number,
  every: number,
  value: (time: number) => number | null,
  of = cpu,
) => {
  let flushed = from;
  for (let time = from; time < to; time += every) {
    const now = value(time);
    store.add(time, now === null ? [] : [{ ...of, value: now }]);
    if (time - flushed < 5 * MINUTE) continue;
    flushed = time;
    store.flush();
    work(store, time);
  }
};
const chart = (store: HistoryStore, from: number, to: number, points = 140, of = cpu) => {
  const drawn = new Chart(from, to, points);
  store.scan(of, drawn.start, to, drawn.detail, drawn.add);
  return drawn.points();
};

describe('history store', () => {
  it('reads an hour back from memory', () => {
    const { store } = open();
    run(store, START, START + HOUR, 15 * SECOND, (time) => (time - START) / MINUTE);
    const points = chart(store, START, START + HOUR, 60);
    expect(points).toHaveLength(60);
    expect(points[30]![1]).toBeCloseTo(30.375, 2);
  });

  it('keeps every point across blocks, days and tiers', () => {
    const { store } = open();
    const days = 65;
    run(store, START, START + days * DAY, MINUTE, (time) => Math.floor((time - START) / DAY));
    for (const range of [HOUR, DAY, 7 * DAY, 30 * DAY, 64 * DAY]) {
      const to = START + days * DAY;
      for (const [time, value] of chart(store, to - range, to)) {
        expect(value, `${range / HOUR} hours, ${new Date(time).toISOString()}`).not.toBeNull();
        expect(Math.abs(value! - (time - START) / DAY)).toBeLessThan(1.1);
      }
    }
  });

  it('shows a short peak in every range', () => {
    const { store } = open();
    const at = START + 40 * DAY + 5 * HOUR + 15 * SECOND;
    run(store, START + 20 * DAY, START + 70 * DAY, 15 * SECOND, (time) => (time === at ? 99 : 10));
    for (const range of [DAY, 7 * DAY, 49 * DAY]) {
      const points = chart(store, at - range / 2, at + range / 2);
      expect(Math.max(...points.map(([, value, , high]) => high ?? value ?? 0))).toBeCloseTo(99, 0);
    }
  });

  it('keeps a gap as a gap and joins sparse points', () => {
    const { store } = open();
    const off = (time: number) => time >= START + 2 * HOUR && time < START + 3 * HOUR;
    run(store, START, START + 6 * HOUR, 30 * SECOND, (time) => (off(time) ? null : 50));
    const points = chart(store, START, START + 6 * HOUR, 72);
    expect(points.filter(([, value]) => value === null).map(([time]) => time)).toEqual(
      Array.from({ length: 12 }, (_, i) => START + 2 * HOUR + i * 5 * MINUTE),
    );
    const sparse = { ...cpu, field: 'temperature' };
    run(store, START + 6 * HOUR, START + 12 * HOUR, 15 * MINUTE, (time) => (time - START) / HOUR, sparse);
    const joined = chart(store, START + 6 * HOUR, START + 11.5 * HOUR, 120, sparse);
    expect(joined.every(([, value]) => value !== null)).toBe(true);
  });

  it('loses at most five minutes in a power cut', () => {
    const path = file();
    const { store } = open(path);
    run(store, START, START + 5 * HOUR + 3 * MINUTE, 30 * SECOND, (time) => (time - START) / MINUTE);
    const { store: again } = open(path);
    const points = chart(again, START, START + 5 * HOUR, 60);
    expect(points.slice(0, 58).every(([, value]) => value !== null)).toBe(true);
    expect(points[20]![1]).toBeCloseTo(102.25, 0);
  });

  it('keeps everything in a normal restart and after days off', () => {
    const path = file();
    const first = open(path);
    run(first.store, START, START + 30 * HOUR, 30 * SECOND, () => 20);
    first.store.flush(true);
    first.db.close();
    const { store } = open(path);
    run(store, START + 5 * DAY, START + 6 * DAY, 30 * SECOND, () => 40);
    const points = chart(store, START, START + 6 * DAY, 144);
    expect(points.slice(0, 30).every(([, value]) => value === 20)).toBe(true);
    expect(points.slice(31, 119).every(([, value]) => value === null)).toBe(true);
    expect(points.slice(121).every(([, value]) => value === 40)).toBe(true);
  });

  it('follows a clock that was wrong', () => {
    const { store } = open();
    run(store, START + 3 * DAY, START + 3 * DAY + HOUR, 30 * SECOND, () => 1);
    run(store, START, START + HOUR, 30 * SECOND, () => 2);
    expect(chart(store, START, START + HOUR, 60).every(([, value]) => value === 2)).toBe(true);
  });

  it('counts increases per hour, also after a restart of the counter', () => {
    const { store } = open();
    const restarts = { kind: 'app', id: 'immich', field: 'restarts' };
    const values = [100, 100, 103, 104, 2, 2];
    for (const [i, value] of values.entries()) store.add(START + i * 20 * MINUTE, [{ ...restarts, value }]);
    const sums: number[] = [];
    store.tally.hours(store.names.find(restarts)!.series, START, START + 2 * HOUR, (_, sum) => sums.push(sum));
    expect(sums).toEqual([3, 3]);
  });

  it('removes what is older than the days of the plugin', () => {
    const { store, db } = open(':memory:', 7);
    run(store, START, START + 40 * DAY, 5 * MINUTE, () => 5);
    const points = chart(store, START, START + 40 * DAY, 40);
    expect(points.slice(0, 30).every(([, value]) => value === null)).toBe(true);
    expect(points.slice(34).every(([, value]) => value === 5)).toBe(true);
    expect(db.get<{ n: number }>('SELECT count(*) AS n FROM series_middle')!.n).toBeLessThan(10);
    expect(db.get<{ n: number }>('SELECT count(*) AS n FROM series_fine')!.n).toBeLessThan(40);
  });
});
