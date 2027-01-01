import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { fine, PEAK_SLOTS } from './grid.ts';

const WIDTH = fine.slots + 24;
const PEAKS = Math.ceil(WIDTH / PEAK_SLOTS) + 1;
export const SPARE_SLOTS = WIDTH - fine.slots;

const grown = <T extends Float32Array | Float64Array | Uint16Array>(old: T, next: T) => {
  next.set(old);
  return next;
};

export class Window {
  head = Number.NaN;
  private size = 64;
  private values = new Float32Array(this.size * WIDTH).fill(Number.NaN);
  private lows = new Float32Array(this.size * PEAKS).fill(Number.NaN);
  private highs = new Float32Array(this.size * PEAKS).fill(Number.NaN);
  private sums = new Float64Array(this.size);
  private counts = new Uint16Array(this.size);

  get bytes() {
    return [this.values, this.lows, this.highs, this.sums, this.counts].reduce((sum, list) => sum + list.byteLength, 0);
  }
  get first() {
    return this.head - WIDTH + 1;
  }
  grow(row: number) {
    if (row < this.size) return;
    while (this.size <= row) this.size *= 2;
    const empty = (width: number) => new Float32Array(this.size * width).fill(Number.NaN);
    this.values = grown(this.values, empty(WIDTH));
    this.lows = grown(this.lows, empty(PEAKS));
    this.highs = grown(this.highs, empty(PEAKS));
    this.sums = grown(this.sums, new Float64Array(this.size));
    this.counts = grown(this.counts, new Uint16Array(this.size));
  }
  advance(slot: number) {
    if (slot <= this.head) return;
    if (!(slot - this.head < WIDTH)) return this.restart(slot);
    for (let next = this.head + 1; next <= slot; next++) {
      for (let at = next % WIDTH; at < this.values.length; at += WIDTH) this.values[at] = Number.NaN;
      if (next % PEAK_SLOTS) continue;
      for (let at = (next / PEAK_SLOTS) % PEAKS; at < this.lows.length; at += PEAKS)
        this.lows[at] = this.highs[at] = Number.NaN;
    }
    this.sums.fill(0);
    this.counts.fill(0);
    this.head = slot;
  }
  restart(slot: number) {
    this.values.fill(Number.NaN);
    this.lows.fill(Number.NaN);
    this.highs.fill(Number.NaN);
    this.sums.fill(0);
    this.counts.fill(0);
    this.head = slot;
  }
  add(row: number, slot: number, value: number) {
    const at = row * WIDTH + (slot % WIDTH);
    if (slot === this.head) {
      const sum = (this.sums[row] = this.sums[row]! + value);
      const count = (this.counts[row] = this.counts[row]! + 1);
      this.values[at] = sum / count;
    } else if (Number.isNaN(this.values[at]!)) this.values[at] = value;
    this.widen(row, Math.floor(slot / PEAK_SLOTS), value, value);
  }
  private widen(row: number, peak: number, low: number, high: number) {
    const at = row * PEAKS + (peak % PEAKS);
    if (!(this.lows[at]! <= low)) this.lows[at] = low;
    if (!(this.highs[at]! >= high)) this.highs[at] = high;
  }
  value(row: number, slot: number) {
    return slot > this.head || slot < this.first ? Number.NaN : this.values[row * WIDTH + (slot % WIDTH)]!;
  }
  newest(row: number) {
    for (let slot = this.head; slot >= this.first; slot--) {
      const value = this.values[row * WIDTH + (slot % WIDTH)]!;
      if (!Number.isNaN(value)) return value;
    }
    return Number.NaN;
  }
  clear(row: number) {
    this.values.fill(Number.NaN, row * WIDTH, (row + 1) * WIDTH);
    this.lows.fill(Number.NaN, row * PEAKS, (row + 1) * PEAKS);
    this.highs.fill(Number.NaN, row * PEAKS, (row + 1) * PEAKS);
    this.sums[row] = 0;
    this.counts[row] = 0;
  }
  low(row: number, peak: number) {
    return this.lows[row * PEAKS + (peak % PEAKS)]!;
  }
  high(row: number, peak: number) {
    return this.highs[row * PEAKS + (peak % PEAKS)]!;
  }

  dump(from: number, to: number, series: number[]): Uint8Array | null {
    const length = to - from + 1;
    const firstPeak = Math.floor(from / PEAK_SLOTS);
    const peaks = Math.floor(to / PEAK_SLOTS) - firstPeak + 1;
    const width = length + peaks * 2;
    const rows: number[] = [];
    for (let row = 0; row < series.length; row++) {
      if (!series[row]) continue;
      for (let slot = from; slot <= to; slot++)
        if (!Number.isNaN(this.value(row, slot))) {
          rows.push(row);
          break;
        }
    }
    if (!rows.length) return null;
    const head = new Uint32Array([rows.length, length, ...rows.map((row) => series[row]!)]);
    const body = new Float32Array(rows.length * width);
    rows.forEach((row, line) => {
      for (let i = 0; i < length; i++) body[line + i * rows.length] = this.value(row, from + i);
      for (let i = 0; i < peaks; i++) {
        body[line + (length + i * 2) * rows.length] = this.low(row, firstPeak + i);
        body[line + (length + i * 2 + 1) * rows.length] = this.high(row, firstPeak + i);
      }
    });
    return deflateRawSync(Buffer.concat([Buffer.from(head.buffer), Buffer.from(body.buffer)]), { level: 3 });
  }
  load(from: number, data: Uint8Array, rowOf: (series: number) => number | undefined) {
    const plain = new Uint8Array(inflateRawSync(data));
    const [count = 0, length = 0] = new Uint32Array(plain.buffer, 0, 2);
    const ids = new Uint32Array(plain.buffer, 8, count);
    const body = new Float32Array(plain.buffer, 8 + count * 4);
    const firstPeak = Math.floor(from / PEAK_SLOTS);
    const peaks = Math.floor((from + length - 1) / PEAK_SLOTS) - firstPeak + 1;
    ids.forEach((id, line) => {
      const row = rowOf(id);
      if (row === undefined) return;
      for (let i = 0; i < length; i++) {
        const value = body[line + i * count]!;
        if (!Number.isNaN(value)) this.values[row * WIDTH + ((from + i) % WIDTH)] = value;
      }
      for (let i = 0; i < peaks; i++) {
        const low = body[line + (length + i * 2) * count]!;
        if (!Number.isNaN(low)) this.widen(row, firstPeak + i, low, body[line + (length + i * 2 + 1) * count]!);
      }
    });
  }
}
