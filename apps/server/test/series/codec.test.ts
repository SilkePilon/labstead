import { describe, expect, it } from 'vitest';
import { decode, encode } from '../../src/series/codec.ts';

const read = (bytes: Uint8Array) => {
  const points: [number, number, number, number][] = [];
  decode(bytes, (...point) => points.push(point));
  return points;
};
const filled = (length: number, value: (slot: number) => number) =>
  Float32Array.from({ length }, (_, slot) => value(slot));

describe('block codec', () => {
  it('keeps whole numbers and decimals exact', () => {
    const counts = filled(240, (slot) => 1200 + ((slot * 7) % 31));
    expect(read(encode([counts])!).map((point) => point[1])).toEqual([...counts]);
    const warm = filled(240, (slot) => 51.3 + (slot % 9) / 10);
    for (const [slot, value] of read(encode([warm])!)) expect(value).toBeCloseTo(51.3 + (slot % 9) / 10, 9);
  });

  it('stores a flat series in a few bytes', () => {
    const bytes = encode([filled(240, () => 100)])!;
    expect(bytes.length).toBeLessThan(16);
    expect(read(bytes)).toHaveLength(240);
  });

  it('stays within a thousandth of the range', () => {
    const memory = filled(240, (slot) => 8e9 + Math.sin(slot / 9) * 3e8 + (slot % 5) * 1e6);
    const range = Math.max(...memory) - Math.min(...memory);
    for (const [slot, value] of read(encode([memory])!))
      expect(Math.abs(value - memory[slot]!)).toBeLessThan(range / 1000);
  });

  it('keeps gaps and sparse points', () => {
    const sparse = filled(240, (slot) => (slot % 10 === 3 && (slot < 80 || slot > 160) ? slot : Number.NaN));
    const points = read(encode([sparse])!);
    expect(points.map((point) => point[0])).toEqual([...sparse.keys()].filter((slot) => !Number.isNaN(sparse[slot]!)));
    expect(encode([filled(240, () => Number.NaN)])).toBeNull();
  });

  it('keeps low and high around the mean', () => {
    const mean = filled(288, (slot) => 20 + (slot % 7));
    const low = mean.map((value, slot) => value - (slot % 3));
    const high = mean.map((value, slot) => (slot === 100 ? 97 : value));
    const points = read(encode([mean, low, high])!);
    expect(points[100]).toEqual([100, mean[100], low[100], 97]);
    expect(points[101]![3]).toBe(points[101]![1]);
  });
});
