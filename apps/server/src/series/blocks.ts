import type { Db } from '../core.ts';
import { decode, encode } from './codec.ts';
import { fine, keyOf, middle, PEAK_SLOTS, type Tier } from './grid.ts';

export type Point = (time: number, span: number, mean: number, low: number, high: number) => void;

const PEAKS = fine.slots / PEAK_SLOTS;

export const encodeFine = (values: Float32Array, lows: Float32Array, highs: Float32Array): Uint8Array | null => {
  const body = encode([values]);
  if (!body) return null;
  let known = true;
  for (let peak = 0; peak < PEAKS && known; peak++) {
    let low = Number.NaN;
    let high = Number.NaN;
    for (let slot = peak * PEAK_SLOTS; slot < (peak + 1) * PEAK_SLOTS; slot++) {
      const value = values[slot]!;
      if (Number.isNaN(value)) continue;
      if (!(low <= value)) low = value;
      if (!(high >= value)) high = value;
    }
    known = Object.is(low, lows[peak]!) && Object.is(high, highs[peak]!);
  }
  const more = known ? null : encode([lows, lows, highs]);
  const block = new Uint8Array(2 + body.length + (more?.length ?? 0));
  block[0] = body.length >> 8;
  block[1] = body.length & 255;
  block.set(body, 2);
  if (more) block.set(more, 2 + body.length);
  return block;
};

export class FivePoints {
  private readonly sums = new Float64Array(PEAKS);
  private readonly counts = new Uint8Array(PEAKS);
  private readonly lows = new Float64Array(PEAKS).fill(Number.POSITIVE_INFINITY);
  private readonly highs = new Float64Array(PEAKS).fill(Number.NEGATIVE_INFINITY);

  add(slot: number, value: number) {
    const peak = Math.floor(slot / PEAK_SLOTS);
    this.sums[peak]! += value;
    this.counts[peak]!++;
    this.widen(peak, value, value);
  }
  widen(peak: number, low: number, high: number) {
    if (low < this.lows[peak]!) this.lows[peak] = low;
    if (high > this.highs[peak]!) this.highs[peak] = high;
  }
  each(start: number, point: Point) {
    for (let peak = 0; peak < PEAKS; peak++) {
      const count = this.counts[peak]!;
      if (count)
        point(start + peak * middle.step, middle.step, this.sums[peak]! / count, this.lows[peak]!, this.highs[peak]!);
    }
  }
}

export const decodeFine = (block: Uint8Array, start: number, wide: boolean, point: Point) => {
  const end = 2 + block[0]! * 256 + block[1]!;
  const body = block.subarray(2, end);
  if (!wide) {
    decode(body, (slot, value) => point(start + slot * fine.step, fine.step, value, value, value));
    return;
  }
  const five = new FivePoints();
  decode(body, (slot, value) => five.add(slot, value));
  if (end < block.length) decode(block.subarray(end), (peak, _, low, high) => five.widen(peak, low, high));
  five.each(start, point);
};

const statements = (table: Tier['table']) => ({
  get: `SELECT data FROM ${table} WHERE key = ?`,
  put: `INSERT OR REPLACE INTO ${table} (key, data) VALUES (?, ?)`,
  drop: `DELETE FROM ${table} WHERE key = ?`,
  trim: `DELETE FROM ${table} WHERE key IN (SELECT key FROM ${table} WHERE key < ? ORDER BY key LIMIT ?)`,
});
const sql = {
  series_fine: statements('series_fine'),
  series_middle: statements('series_middle'),
  series_coarse: statements('series_coarse'),
};

export const createBlocks = (db: Db) => ({
  put(tier: Tier, block: number, series: number, data: Uint8Array) {
    db.run(sql[tier.table].put, keyOf(block, series), data);
  },
  drop(tier: Tier, block: number, series: number) {
    return db.run(sql[tier.table].drop, keyOf(block, series)).changes;
  },
  trim(tier: Tier, before: number, limit: number) {
    return db.run(sql[tier.table].trim, keyOf(before, 0), limit).changes;
  },
  read(tier: Tier, block: number, series: number, wide: boolean, point: Point) {
    const data = db.get<{ data: Uint8Array }>(sql[tier.table].get, keyOf(block, series))?.data;
    if (!data) return;
    const start = block * tier.span;
    if (tier === fine) decodeFine(data, start, wide, point);
    else decode(data, (slot, mean, low, high) => point(start + slot * tier.step, tier.step, mean, low, high));
  },
});
export type Blocks = ReturnType<typeof createBlocks>;
