import type { SeriesPoint } from '@labstead/protocol';
import type { Point } from './blocks.ts';
import { coarse, fine, middle } from './grid.ts';
import type { Detail } from './store.ts';

const MISSED_SAMPLES = 2.5;
const SHORTEST_GAP = 4 * fine.step;

export class Chart {
  readonly start: number;
  readonly step: number;
  readonly length: number;
  private readonly sums: Float64Array;
  private readonly weights: Float64Array;
  private readonly lows: Float64Array;
  private readonly highs: Float64Array;

  constructor(from: number, to: number, points: number) {
    this.step = Math.max(1, Math.ceil((to - from) / points / fine.step)) * fine.step;
    this.start = Math.floor(from / this.step) * this.step;
    this.length = Math.max(1, Math.ceil((to - this.start) / this.step));
    this.sums = new Float64Array(this.length);
    this.weights = new Float64Array(this.length);
    this.lows = new Float64Array(this.length).fill(Number.POSITIVE_INFINITY);
    this.highs = new Float64Array(this.length).fill(Number.NEGATIVE_INFINITY);
  }
  get detail(): Detail {
    return this.step >= coarse.step ? 'coarse' : this.step >= middle.step ? 'middle' : 'fine';
  }
  get firstFilled() {
    const at = this.weights.findIndex(Boolean);
    return at < 0 ? null : this.start + at * this.step;
  }
  readonly add: Point = (time, span, mean, low, high) => {
    const first =
      span > this.step
        ? Math.floor((time - this.start) / this.step)
        : Math.floor((time + span / 2 - this.start) / this.step);
    const last = span > this.step ? Math.ceil((time + span - this.start) / this.step) - 1 : first;
    for (let at = Math.max(0, first); at <= Math.min(last, this.length - 1); at++) {
      this.sums[at]! += mean * span;
      this.weights[at]! += span;
      if (low < this.lows[at]!) this.lows[at] = low;
      if (high > this.highs[at]!) this.highs[at] = high;
    }
  };

  points(): SeriesPoint[] {
    const filled: number[] = [];
    for (let at = 0; at < this.length; at++) if (this.weights[at]) filled.push(at);
    const points = Array.from({ length: this.length }, (_, at): SeriesPoint => [this.start + at * this.step, null]);
    if (!filled.length) return points;
    const distances = filled.slice(1).map((at, i) => at - filled[i]!);
    const usual = distances.sort((a, b) => a - b)[Math.floor(distances.length / 2)] ?? 1;
    const longest = Math.max(1, usual * MISSED_SAMPLES, SHORTEST_GAP / this.step);
    filled.forEach((at, i) => {
      const value = this.sums[at]! / this.weights[at]!;
      const point = points[at]!;
      point[1] = value;
      if (this.highs[at]! > this.lows[at]!) point.push(this.lows[at]!, this.highs[at]!);
      const before = filled[i - 1];
      if (before === undefined || at - before === 1 || at - before > longest) return;
      const from = points[before]![1]!;
      for (let between = before + 1; between < at; between++)
        points[between]![1] = from + ((value - from) * (between - before)) / (at - before);
    });
    const last = filled[filled.length - 1]!;
    if (this.length - last <= longest)
      for (let at = last + 1; at < this.length; at++) points[at]![1] = points[last]![1];
    return points;
  }
}
