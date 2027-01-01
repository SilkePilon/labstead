import type { Db } from '../core.ts';
import { Reader, Writer } from './bytes.ts';
import { DAY, HOUR, keyOf } from './grid.ts';

const HOURS = 24;
const PARTS = 1000;

interface Day {
  sums: Float64Array;
  changed: boolean;
}

const out = new Writer();
const pack = (sums: Float64Array) => {
  let filled = 0;
  for (let hour = 0; hour < HOURS; hour++) if (sums[hour]) filled += 2 ** hour;
  out.count(filled);
  for (const sum of sums) if (sum) out.signed(Math.round(sum * PARTS));
  return out.take();
};
const unpack = (data: Uint8Array) => {
  const input = new Reader(data);
  const filled = input.count();
  return Float64Array.from({ length: HOURS }, (_, hour) => (filled & (1 << hour) ? input.signed() / PARTS : 0));
};

export class Tally {
  private readonly db: Db;
  private readonly days = new Map<number, Day>();
  private newest = 0;

  constructor(db: Db) {
    this.db = db;
  }
  private stored(key: number) {
    const data = this.db.get<{ data: Uint8Array }>('SELECT data FROM series_hours WHERE key = ?', key)?.data;
    return data && unpack(data);
  }
  add(series: number, time: number, value: number) {
    const day = Math.floor(time / DAY);
    const key = keyOf(day, series);
    let entry = this.days.get(key);
    if (!entry) this.days.set(key, (entry = { sums: this.stored(key) ?? new Float64Array(HOURS), changed: false }));
    entry.sums[Math.floor((time % DAY) / HOUR)]! += value;
    entry.changed = true;
    this.newest = Math.max(this.newest, day);
  }
  flush() {
    const today = keyOf(this.newest, 0);
    for (const [key, entry] of this.days) {
      if (entry.changed)
        this.db.run('INSERT OR REPLACE INTO series_hours (key, data) VALUES (?, ?)', key, pack(entry.sums));
      entry.changed = false;
      if (key < today) this.days.delete(key);
    }
  }
  hours(series: number, from: number, to: number, each: (time: number, sum: number) => void) {
    for (let day = Math.floor(from / DAY); day * DAY < to; day++) {
      const key = keyOf(day, series);
      const sums = this.days.get(key)?.sums ?? this.stored(key);
      sums?.forEach((sum, hour) => {
        const time = day * DAY + hour * HOUR;
        if (time >= from && time < to) each(time, sum);
      });
    }
  }
  drop(day: number, series: number) {
    this.db.run('DELETE FROM series_hours WHERE key = ?', keyOf(day, series));
  }
}
