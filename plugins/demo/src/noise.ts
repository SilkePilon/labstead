import { DAY, dayOf, hourOf, MINUTE, SECOND } from './time.ts';

const MOST_SEEDS = 4000;
const seeds = new Map<string, number>();
export function seedOf(text: string): number {
  const known = seeds.get(text);
  if (known !== undefined) return known;
  let hash = 2_166_136_261;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16_777_619);
  if (seeds.size >= MOST_SEEDS) seeds.clear();
  seeds.set(text, hash >>> 0);
  return hash >>> 0;
}

export function dice(seed: number, index: number): number {
  let hash = Math.imul(seed ^ Math.imul(index | 0, 374_761_393), 668_265_263);
  hash = Math.imul(hash ^ (hash >>> 15), 2_246_822_519);
  return ((hash ^ (hash >>> 13)) >>> 0) / 4_294_967_296;
}

export function wave(seed: number, at: number): number {
  const index = Math.floor(at);
  const part = at - index;
  const ease = part * part * (3 - 2 * part);
  const from = dice(seed, index);
  return (from + (dice(seed, index + 1) - from) * ease) * 2 - 1;
}

export type Rhythm = 'flat' | 'day' | 'evening' | 'night' | 'visitors';
type Hill = [hour: number, width: number, height: number];
const hills: Record<Rhythm, [floor: number, ...Hill[]]> = {
  flat: [1],
  day: [0.45, [10.5, 2.6, 0.9], [15, 2.8, 0.8], [20.5, 2.2, 0.6]],
  evening: [0.3, [13, 1.8, 0.35], [20.8, 2.1, 2.4]],
  night: [0.5, [3, 1.1, 2.6]],
  visitors: [0.22, [11, 3, 1], [16, 3, 0.9], [20.5, 2.4, 1.2]],
};
const STEPS = 96;

const heightAt = ([floor, ...list]: (typeof hills)[Rhythm], hour: number) =>
  list.reduce((total, [top, width, height]) => {
    const away = Math.min(Math.abs(hour - top), 24 - Math.abs(hour - top));
    return total + height * Math.exp(-(away * away) / (2 * width * width));
  }, floor);

const makeCurve = (rhythm: Rhythm) => {
  const raw = Array.from({ length: STEPS }, (_, step) => heightAt(hills[rhythm], (step / STEPS) * 24));
  const mean = raw.reduce((sum, value) => sum + value, 0) / STEPS;
  const values = raw.map((value) => value / mean);
  const sums = [0];
  for (const value of values) sums.push(sums.at(-1)! + value / STEPS);
  return { values, sums };
};
const curves = new Map<Rhythm, ReturnType<typeof makeCurve>>();
const curveOf = (rhythm: Rhythm) => {
  const known = curves.get(rhythm);
  if (known) return known;
  const made = makeCurve(rhythm);
  curves.set(rhythm, made);
  return made;
};

export function rhythmAt(rhythm: Rhythm, time: number): number {
  const { values } = curveOf(rhythm);
  const at = (hourOf(time) / 24) * STEPS;
  const index = Math.floor(at);
  const from = values[index % STEPS]!;
  return from + (values[(index + 1) % STEPS]! - from) * (at - index);
}

export function passedToday(rhythm: Rhythm, time: number): number {
  const { sums } = curveOf(rhythm);
  const at = (hourOf(time) / 24) * STEPS;
  const index = Math.floor(at);
  return sums[index]! + ((sums[index + 1] ?? 1) - sums[index]!) * (at - index);
}

export interface Shape {
  rhythm?: Rhythm;
  sway?: number;
  follows?: number;
  jitter?: number;
  bursts?: number;
}

const BURST = 4 * MINUTE;
export function burst(name: string, time: number, chance = 0.45): number {
  const seed = seedOf(`${name}.burst`);
  const index = Math.floor(time / BURST);
  if (dice(seed, index) > chance) return 0;
  const length = (0.25 + dice(seed + 1, index) * 0.45) * BURST;
  const part = (time - index * BURST - dice(seed + 2, index) * (BURST - length)) / length;
  return part <= 0 || part >= 1 ? 0 : Math.sin(part * Math.PI) ** 0.6 * (0.5 + dice(seed + 3, index));
}

export function level(
  name: string,
  base: number,
  time: number,
  { rhythm = 'day', sway = 0.15, follows = 0.5, jitter = 0, bursts = 0 }: Shape = {},
): number {
  const seed = seedOf(name);
  const daily = 1 + (rhythmAt(rhythm, time) - 1) * follows;
  const slow = wave(seed, time / (DAY / 7));
  const quick = wave(seed + 1, time / (DAY / 180));
  const shake = jitter && jitter * wave(seed + 2, time / (40 * SECOND));
  const extra = bursts && bursts * burst(name, time);
  return base * Math.max(0.05, daily * (1 + sway * (0.6 * slow + 0.4 * quick) + shake) + extra);
}

export function today(name: string, perDay: number, time: number, rhythm: Rhythm = 'day', sway = 0.25): number {
  const whole = perDay * (1 + sway * (dice(seedOf(name), dayOf(time)) * 2 - 1));
  return Math.round(whole * passedToday(rhythm, time));
}

export const pick = <T>(list: readonly T[], seed: number, index: number): T =>
  list[Math.floor(dice(seed, index) * list.length)]!;
