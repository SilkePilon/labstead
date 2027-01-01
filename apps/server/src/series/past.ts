import { HOUR } from './grid.ts';
import type { Measured } from './older.ts';

const MISSED = 2.5;

const usualDistance = (points: Measured) => {
  const distances = points.slice(1).map(([time], i) => time - points[i]![0]);
  return distances.sort((a, b) => a - b)[Math.floor(distances.length / 2)] ?? HOUR;
};
const overHours = (from: number, to: number, start: number, each: (hour: number, part: number) => void) => {
  for (let hour = Math.floor((from - start) / HOUR); start + hour * HOUR < to; hour++) {
    const begin = Math.max(from, start + hour * HOUR);
    const end = Math.min(to, start + (hour + 1) * HOUR);
    if (hour >= 0 && end > begin) each(hour, end - begin);
  }
};

export const spreadValues = (
  points: Measured,
  start: number,
  end: number,
  each: (hour: number, part: number, value: number) => void,
) => {
  const usual = usualDistance(points);
  points.forEach(([time, value], i) => {
    const next = points[i + 1]?.[0];
    const until = next !== undefined && next - time <= usual * MISSED ? next : time + usual;
    overHours(time, Math.min(until, end), start, (hour, part) => each(hour, part, value));
  });
};

export const spreadRises = (
  points: Measured,
  start: number,
  end: number,
  each: (hour: number, rise: number) => void,
) => {
  const usual = usualDistance(points);
  for (let i = 1; i < points.length; i++) {
    const [time, value] = points[i]!;
    const [before, old] = points[i - 1]!;
    if (time > end) return;
    const rise = value >= old ? value - old : value;
    const from = time - before <= usual * MISSED ? before : time - HOUR;
    overHours(from, time, start, (hour, part) => each(hour, (rise * part) / (time - from)));
  }
};
