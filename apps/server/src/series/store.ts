import type { Db, Sample, SeriesId } from '../core.ts';
import { type Blocks, createBlocks, encodeFine, FivePoints, type Point } from './blocks.ts';
import { encode } from './codec.ts';
import { blockAt, coarse, DAY, fine, LONGEST_KEEP, MINUTE, middle, PEAK_SLOTS, slotAt, type Tier } from './grid.ts';
import { Names, type Row } from './names.ts';
import { Tally } from './tally.ts';
import { SPARE_SLOTS, Window } from './window.ts';

const PIECE = 100;
const TRIM_PIECE = 400;
const CLOCK_DRIFT = 10 * MINUTE;

export interface StoreOptions {
  isCounter(kind: string, field: string): boolean;
  keepOf(kind: string, id: string): number;
}
export type Detail = 'fine' | 'middle' | 'coarse';

export const migrations = [
  {
    id: 'series-1',
    sql: `
      CREATE TABLE series_names (
        id INTEGER PRIMARY KEY, kind TEXT NOT NULL, item TEXT NOT NULL, field TEXT NOT NULL,
        seen INTEGER NOT NULL, keep INTEGER NOT NULL DEFAULT ${LONGEST_KEEP}, kept INTEGER NOT NULL DEFAULT ${LONGEST_KEEP},
        UNIQUE (kind, item, field)
      );
      CREATE TABLE series_journal (slot INTEGER PRIMARY KEY, last INTEGER NOT NULL, data BLOB NOT NULL);
      CREATE TABLE series_fine (key INTEGER PRIMARY KEY, data BLOB NOT NULL);
      CREATE TABLE series_middle (key INTEGER PRIMARY KEY, data BLOB NOT NULL);
      CREATE TABLE series_coarse (key INTEGER PRIMARY KEY, data BLOB NOT NULL);
      CREATE TABLE series_hours (key INTEGER PRIMARY KEY, data BLOB NOT NULL);
      CREATE TABLE series_marks (name TEXT PRIMARY KEY, value INTEGER NOT NULL) WITHOUT ROWID;
    `,
  },
];

export class HistoryStore {
  readonly names: Names;
  readonly tally: Tally;
  readonly window = new Window();
  private readonly db: Db;
  private readonly blocks: Blocks;
  private readonly options: StoreOptions;
  private open = Number.NaN;
  private saved = Number.NaN;
  private middleDone = Number.NaN;
  private coarseDone = Number.NaN;
  private cleaned = Number.NaN;

  constructor(db: Db, options: StoreOptions) {
    this.db = db;
    this.options = options;
    this.names = new Names(db);
    this.tally = new Tally(db);
    this.blocks = createBlocks(db);
    this.load();
  }

  private mark(name: string) {
    return this.db.get<{ value: number }>('SELECT value FROM series_marks WHERE name = ?', name)?.value ?? Number.NaN;
  }
  private setMark(name: string, value: number) {
    this.db.run('INSERT OR REPLACE INTO series_marks (name, value) VALUES (?, ?)', name, value);
    return value;
  }
  private load() {
    this.middleDone = this.mark('middle');
    this.coarseDone = this.mark('coarse');
    this.cleaned = this.mark('cleaned');
    const journal = this.db.all<{ slot: number; last: number; data: Uint8Array }>(
      'SELECT slot, last, data FROM series_journal ORDER BY slot',
    );
    for (const { slot, last, data } of journal) {
      this.advance(last);
      this.window.load(slot, data, (series) => {
        const row = this.names.restore(series);
        if (row) this.window.grow(row.row);
        return row?.row;
      });
      this.saved = this.window.head;
    }
    for (const row of this.names.rows) if (row) row.last = this.window.newest(row.row);
  }

  private advance(slot: number) {
    if (Number.isNaN(this.open)) {
      this.open = blockAt(slot * fine.step, fine);
      this.saved = slot - 1;
      if (Number.isNaN(this.middleDone)) this.middleDone = this.setMark('middle', blockAt(slot * fine.step, middle));
      if (Number.isNaN(this.coarseDone)) this.coarseDone = this.setMark('coarse', blockAt(slot * fine.step, coarse));
    }
    if (slot >= (this.open + 1) * fine.slots + SPARE_SLOTS) this.closeNow(blockAt(slot * fine.step, fine));
    this.window.advance(slot);
  }

  add(time: number, samples: Sample[]) {
    const slot = slotAt(time);
    if (slot < this.window.head - CLOCK_DRIFT / fine.step) {
      this.closeNow(blockAt(time, fine));
      this.window.restart(slot);
      this.saved = slot - 1;
    } else this.advance(slot);
    const day = Math.floor(time / DAY);
    for (const sample of samples) {
      if (!Number.isFinite(sample.value)) continue;
      let row = this.names.active(sample);
      if (!row) {
        row = this.names.open(sample, day);
        this.window.grow(row.row);
      }
      row.counter ??= this.options.isCounter(sample.kind, sample.field);
      if (row.counter) {
        const fell = Math.fround(sample.value) < Math.fround(row.last);
        const rise = fell ? sample.value : sample.value - row.last;
        if (rise > 0) this.tally.add(row.series, time, rise);
        row.last = sample.value;
      }
      this.window.add(row.row, slot, sample.value);
    }
  }

  flush(all = false) {
    if (Number.isNaN(this.open)) return;
    const from = Math.max(this.saved + 1, this.window.first);
    const to = all ? this.window.head : this.window.head - 1;
    this.db.batch(() => {
      this.tally.flush();
      if (to < from) return;
      const data = this.window.dump(
        from,
        to,
        this.names.rows.map((row) => row?.series ?? 0),
      );
      if (data)
        this.db.run('INSERT OR REPLACE INTO series_journal (slot, last, data) VALUES (?, ?, ?)', from, to, data);
    });
    if (to >= from) this.saved = all ? to - 1 : to;
  }

  private closeRow(row: Row) {
    const first = this.open * fine.slots;
    const values = Float32Array.from({ length: fine.slots }, (_, i) => this.window.value(row.row, first + i));
    const peaks = fine.slots / PEAK_SLOTS;
    const lows = Float32Array.from({ length: peaks }, (_, i) => this.window.low(row.row, first / PEAK_SLOTS + i));
    const highs = Float32Array.from({ length: peaks }, (_, i) => this.window.high(row.row, first / PEAK_SLOTS + i));
    const block = encodeFine(values, lows, highs);
    if (block) {
      this.blocks.put(fine, this.open, row.series, block);
      const day = Math.floor((first * fine.step) / DAY);
      if (row.seen !== day) this.names.touch(row, day, this.options.keepOf(row.kind, row.id));
    } else if (Number.isNaN(this.window.newest(row.row))) {
      this.window.clear(row.row);
      this.names.close(row);
    }
  }
  private closed() {
    this.open++;
    this.db.run('DELETE FROM series_journal WHERE last < ?', this.open * fine.slots);
  }
  private closeNow(next: number) {
    this.db.batch(() => {
      while (this.window.head >= this.open * fine.slots) {
        for (const row of this.names.rows) if (row) this.closeRow(row);
        this.open++;
      }
      this.db.run('DELETE FROM series_journal');
    });
    this.open = next;
  }

  *chores(now: number): Generator<void> {
    while (this.window.head >= (this.open + 1) * fine.slots) {
      const open = this.open;
      for (let at = 0; at < this.names.rows.length && this.open === open; at += PIECE) {
        this.db.batch(() => {
          for (const row of this.names.rows.slice(at, at + PIECE)) if (row) this.closeRow(row);
        });
        yield;
      }
      if (this.open === open) this.db.batch(() => this.closed());
      yield;
    }
    while ((this.middleDone + 1) * middle.span <= this.open * fine.span) {
      yield* this.roll(middle, this.middleDone, fine);
      this.middleDone = this.setMark('middle', this.middleDone + 1);
    }
    while ((this.coarseDone + 1) * coarse.span <= this.middleDone * middle.span) {
      yield* this.roll(coarse, this.coarseDone, middle);
      this.coarseDone = this.setMark('coarse', this.coarseDone + 1);
    }
    yield* this.clean(now);
  }

  private *roll(to: Tier, block: number, from: Tier): Generator<void> {
    const start = block * to.span;
    const names = this.names.seenSince(Math.floor(start / DAY));
    const first = start / from.span;
    const ratio = to.span / from.span;
    const piece = to === middle ? 20 : 10;
    for (let at = 0; at < names.length; at += piece) {
      this.db.batch(() => {
        for (const series of names.slice(at, at + piece)) this.rollOne(to, block, start, from, first, ratio, series);
      });
      yield;
    }
  }
  private rollOne(to: Tier, block: number, start: number, from: Tier, first: number, ratio: number, series: number) {
    const sums = new Float64Array(to.slots);
    const counts = new Uint16Array(to.slots);
    const lows = new Float64Array(to.slots).fill(Number.NaN);
    const highs = new Float64Array(to.slots).fill(Number.NaN);
    for (let i = 0; i < ratio; i++)
      this.blocks.read(from, first + i, series, true, (time, _, mean, low, high) => {
        const slot = Math.floor((time - start) / to.step);
        sums[slot]! += mean;
        counts[slot]!++;
        if (!(lows[slot]! <= low)) lows[slot] = low;
        if (!(highs[slot]! >= high)) highs[slot] = high;
      });
    const means = sums.map((sum, slot) => (counts[slot] ? sum / counts[slot]! : Number.NaN));
    const data = encode([means, lows, highs]);
    if (data) this.blocks.put(to, block, series, data);
  }

  private *clean(now: number): Generator<void> {
    const today = Math.floor(now / DAY);
    if (this.cleaned === today) return;
    const limits = [
      [fine, Math.min(blockAt(now - fine.days * DAY, fine), (this.middleDone * middle.span) / fine.span)],
      [middle, Math.min(blockAt(now - middle.days * DAY, middle), (this.coarseDone * coarse.span) / middle.span)],
    ] as const;
    for (const [tier, before] of limits) while (this.blocks.trim(tier, before, TRIM_PIECE) === TRIM_PIECE) yield;
    for (let after = 0; ; ) {
      const list = this.db.all<{ id: number; seen: number; keep: number; kept: number }>(
        'SELECT id, seen, keep, kept FROM series_names WHERE id > ? ORDER BY id LIMIT 50',
        after,
      );
      if (!list.length) break;
      this.db.batch(() => {
        for (const one of list) this.trimOne(one, today);
      });
      after = list[list.length - 1]!.id;
      yield;
    }
    this.cleaned = this.setMark('cleaned', today);
  }
  private trimOne({ id, seen, keep, kept }: { id: number; seen: number; keep: number; kept: number }, today: number) {
    const gone = today - seen > Math.max(keep, middle.days);
    const until = today - (gone ? 0 : keep);
    const oldest = today - Math.max(kept, keep, LONGEST_KEEP);
    if (kept !== keep || gone) {
      for (let day = Math.max(today - middle.days - 2, today - Math.max(kept, keep)); day < until; day++)
        this.blocks.drop(middle, day, id);
      for (let day = oldest; day < until; day++) this.tally.drop(day, id);
      this.db.run('UPDATE series_names SET kept = ? WHERE id = ?', keep, id);
    } else
      for (let day = until - 3; day < until; day++) {
        this.blocks.drop(middle, day, id);
        this.tally.drop(day, id);
      }
    const lastCoarse = blockAt(until * DAY, coarse);
    const firstCoarse = kept !== keep || gone ? blockAt(oldest * DAY, coarse) - 1 : lastCoarse - 2;
    for (let block = firstCoarse; block < lastCoarse; block++) this.blocks.drop(coarse, block, id);
    if (gone && !this.names.rows.some((row) => row?.series === id))
      this.db.run('DELETE FROM series_names WHERE id = ?', id);
  }

  scan(of: SeriesId, begin: number, to: number, detail: Detail, point: Point) {
    const found = this.names.find(of);
    if (!found || Number.isNaN(this.open)) return;
    const { series, keep } = found;
    const wide = detail !== 'fine';
    const live = this.open * fine.span;
    const middleEnd = this.middleDone * middle.span;
    const coarseEnd = this.coarseDone * coarse.span;
    const now = (this.window.head + 1) * fine.step;
    const from = Math.max(begin, now - keep * DAY);
    const fineStart = Math.min(middleEnd, now - fine.days * DAY);
    const middleStart = Math.min(coarseEnd, now - middle.days * DAY);
    const steps = {
      fine: [middleStart, fineStart],
      middle: [middleStart, middleEnd],
      coarse: [coarseEnd, middleEnd],
    }[detail] as [number, number];
    const through = (tier: Tier, start: number, end: number) => {
      const first = Math.max(from, start);
      const last = Math.min(to, end);
      for (let block = blockAt(first, tier); first < last && block * tier.span < last; block++)
        this.blocks.read(tier, block, series, wide, (time, span, mean, low, high) => {
          if (time + span > first && time < last) point(time, span, mean, low, high);
        });
    };
    through(coarse, 0, steps[0]);
    through(middle, steps[0], steps[1]);
    through(fine, steps[1], live);
    this.scanWindow(of, Math.max(from, live), to, wide, point);
  }
  private scanWindow(of: SeriesId, from: number, to: number, wide: boolean, point: Point) {
    const row = this.names.active(of);
    if (!row || from >= to) return;
    const first = Math.max(slotAt(from), this.window.first);
    const last = Math.min(Math.ceil(to / fine.step) - 1, this.window.head);
    if (!wide) {
      for (let slot = first; slot <= last; slot++) {
        const value = this.window.value(row.row, slot);
        if (!Number.isNaN(value)) point(slot * fine.step, fine.step, value, value, value);
      }
      return;
    }
    for (let block = Math.floor(first / fine.slots); block * fine.slots <= last; block++) {
      const five = new FivePoints();
      const start = block * fine.slots;
      for (let slot = Math.max(first, start); slot <= Math.min(last, start + fine.slots - 1); slot++) {
        const value = this.window.value(row.row, slot);
        if (!Number.isNaN(value)) five.add(slot - start, value);
      }
      for (let peak = 0; peak < fine.slots / PEAK_SLOTS; peak++) {
        const at = start / PEAK_SLOTS + peak;
        if (at * PEAK_SLOTS < first || at * PEAK_SLOTS > last) continue;
        const low = this.window.low(row.row, at);
        if (!Number.isNaN(low)) five.widen(peak, low, this.window.high(row.row, at));
      }
      five.each(start * fine.step, point);
    }
  }
}
