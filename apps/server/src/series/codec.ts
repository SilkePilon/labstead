import { Reader, Writer } from './bytes.ts';

export type Column = Float32Array | Float64Array;
export type Each = (slot: number, mean: number, low: number, high: number) => void;

const LEVELS = 1023;
const EXACT_LEVELS = 4095;
const MAX_DECIMALS = 3;
const LINEAR = 255;

interface Scale {
  decimals: number | null;
  base: number;
  step: number;
}

const isWhole = (value: number) => Math.abs(value - Math.round(value)) <= Math.max(1, Math.abs(value)) * 1.3e-7;

function scaleOf(columns: Column[], slots: number[]): Scale {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const column of columns)
    for (const slot of slots) {
      const value = column[slot]!;
      if (value < min) min = value;
      if (value > max) max = value;
    }
  for (let decimals = 0; decimals <= MAX_DECIMALS; decimals++) {
    const scale = 10 ** decimals;
    if ((max - min) * scale > EXACT_LEVELS) break;
    if (columns.every((column) => slots.every((slot) => isWhole(column[slot]! * scale))))
      return { decimals, base: Math.round(min * scale), step: scale };
  }
  return { decimals: null, base: min, step: (max - min) / LEVELS || 1 };
}

const levelOf = (value: number, { decimals, base, step }: Scale) =>
  decimals === null ? Math.round((value - base) / step) : Math.round(value * step) - base;

function writeRuns(out: Writer, values: number[], write: (value: number) => void) {
  for (let i = 0; i < values.length; i++) {
    write(values[i]!);
    if (values[i] !== 0) continue;
    let run = 0;
    while (values[i + 1] === 0) {
      run++;
      i++;
    }
    out.count(run);
  }
}
function readRuns(input: Reader, length: number, read: () => number) {
  const values = new Int32Array(length);
  for (let i = 0; i < length; i++) {
    const value = read();
    if (value === 0) i += input.count();
    else values[i] = value;
  }
  return values;
}

const out = new Writer();

export function encode(columns: [mean: Column] | [mean: Column, low: Column, high: Column]): Uint8Array | null {
  const [mean, low, high] = columns;
  const slots: number[] = [];
  for (let slot = 0; slot < mean.length; slot++) if (!Number.isNaN(mean[slot]!)) slots.push(slot);
  if (!slots.length) return null;

  out.byte(columns.length);
  out.count(slots.length);
  out.count(slots[0]!);
  for (let i = 1; i < slots.length; ) {
    const distance = slots[i]! - slots[i - 1]!;
    let times = 1;
    while (i + times < slots.length && slots[i + times]! - slots[i + times - 1]! === distance) times++;
    out.count(distance);
    out.count(times);
    i += times;
  }

  const scale = scaleOf(columns, slots);
  out.byte(scale.decimals ?? LINEAR);
  if (scale.decimals === null) {
    out.float(scale.base);
    out.float(scale.step);
  } else out.signed(scale.base);

  const levels = slots.map((slot) => levelOf(mean[slot]!, scale));
  writeRuns(
    out,
    levels.map((level, i) => level - (levels[i - 1] ?? 0)),
    (value) => out.signed(value),
  );
  if (low && high) {
    writeRuns(
      out,
      slots.map((slot, i) => Math.max(0, levels[i]! - levelOf(low[slot]!, scale))),
      (value) => out.count(value),
    );
    writeRuns(
      out,
      slots.map((slot, i) => Math.max(0, levelOf(high[slot]!, scale) - levels[i]!)),
      (value) => out.count(value),
    );
  }
  return out.take();
}

export function decode(bytes: Uint8Array, each: Each) {
  const input = new Reader(bytes);
  const wide = input.byte() === 3;
  const length = input.count();
  const slots = new Uint16Array(length);
  slots[0] = input.count();
  for (let i = 1; i < length; ) {
    const distance = input.count();
    const end = i + input.count();
    for (; i < end; i++) slots[i] = slots[i - 1]! + distance;
  }
  const decimals = input.byte();
  const exact = decimals !== LINEAR;
  const base = exact ? input.signed() : input.float();
  const step = exact ? 10 ** decimals : input.float();
  const unscale = exact ? (level: number) => (level + base) / step : (level: number) => base + level * step;

  const moves = readRuns(input, length, () => input.signed());
  const under = wide ? readRuns(input, length, () => input.count()) : null;
  const over = wide ? readRuns(input, length, () => input.count()) : null;
  let level = 0;
  for (let i = 0; i < length; i++) {
    level += moves[i]!;
    const mean = unscale(level);
    each(slots[i]!, mean, under?.[i] ? unscale(level - under[i]!) : mean, over?.[i] ? unscale(level + over[i]!) : mean);
  }
}
