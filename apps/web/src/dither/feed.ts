export interface Feed {
  every: number;
  now: () => number;
  at: (time: number) => number;
  top: (from: number, to: number) => number;
}

const MOST = 480;
const EASE = 0.07;
const ROOM = 1.35;
const steps = [2, 5, 10, 15, 30, 60];
const SECOND = 1000;

export class Trace implements Feed {
  every = 5;
  followed = 0;
  left = -Infinity;
  private times: number[] = [];
  private values: number[] = [];
  private scale = 0;
  private readonly floor: number;
  private readonly clock: () => number;

  constructor(clock: () => number, floor = 0) {
    this.clock = clock;
    this.floor = floor;
  }
  get empty() {
    return this.times.length === 0;
  }
  get last() {
    return this.times.at(-1) ?? -Infinity;
  }
  now = () => this.clock() / SECOND - this.every * 1.2;

  fill(points: readonly (readonly [time: number, value: number | null])[], gap: number) {
    this.every = steps.find((step) => step * SECOND >= gap * 0.9) ?? steps.at(-1)!;
    this.times = points.map(([time]) => time);
    this.values = points.map(([, value]) => value ?? Number.NaN);
    this.scale = 0;
  }
  push(time: number, value: number) {
    const last = this.last;
    if (time <= last) return;
    const before = this.values.at(-1)!;
    const hold = time - this.every * SECOND;
    if (hold > last && Number.isFinite(before)) this.add(hold, before);
    this.add(time, value);
  }
  cut(time: number) {
    if (!this.empty && Number.isFinite(this.values.at(-1)!)) this.push(time, Number.NaN);
  }
  private add(time: number, value: number) {
    this.times.push(time);
    this.values.push(value);
    if (this.times.length <= MOST) return;
    this.times.shift();
    this.values.shift();
  }
  private find(time: number) {
    let low = 0;
    let high = this.times.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.times[middle]! <= time) low = middle + 1;
      else high = middle;
    }
    return low - 1;
  }
  at = (seconds: number) => {
    const time = seconds * SECOND;
    const i = this.find(time);
    if (i < 0) return Number.NaN;
    const a = this.values[i]!;
    const b = this.values[i + 1];
    if (b === undefined) return a;
    const t = (time - this.times[i]!) / (this.times[i + 1]! - this.times[i]!);
    return a + (b - a) * t * t * (3 - 2 * t);
  };
  top = (from: number, to: number) => {
    let high = 0;
    for (
      let i = Math.max(0, this.find(from * SECOND));
      i < this.times.length && this.times[i]! <= to * SECOND + this.every * SECOND;
      i++
    )
      if (this.values[i]! > high) high = this.values[i]!;
    const goal = Math.max(high * ROOM, this.floor, 1e-9);
    this.scale = this.scale ? this.scale + (goal - this.scale) * EASE : goal;
    return this.scale;
  };
  recent(count: number) {
    const now = this.now();
    return Array.from({ length: count }, (_, i) => this.at(now - i * this.every)).filter(Number.isFinite);
  }
}
