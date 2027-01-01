import type { Item } from '@labstead/sdk';
import { ask, readVersion } from './live.ts';
import { type KumaLab, wayOf } from './options.ts';
import type { Reply } from './session.ts';
import { type Beat, timeOf } from './shape.ts';

type Points = [time: number, value: number][];
interface Slice {
  timestamp: number;
  up: number;
  down: number;
  avgPing?: number | null;
}
interface Wanted {
  item: Item;
  field: string;
  from: number;
  to: number;
  step: number;
}

const HOUR = 3_600_000;
const YEAR = 365 * 24;
const WEEK = 7 * 24;
const UP = 1;
const DOWN = 0;

const fromSlice = (field: string, { timestamp, up, down, avgPing }: Slice): Points => {
  const at = timestamp * 1000;
  if (up + down === 0) return [];
  if (field === 'up') return [[at, (up / (up + down)) * 100]];
  return up > 0 && typeof avgPing === 'number' ? [[at, avgPing]] : [];
};
const fromBeat = (field: string, { status, time, ping }: Beat): Points => {
  const at = timeOf(time);
  if (at === undefined || (status !== UP && status !== DOWN)) return [];
  if (field === 'up') return [[at, status === UP ? 100 : 0]];
  return status === UP && typeof ping === 'number' ? [[at, ping]] : [];
};
export function thin(points: Points, from: number, step: number): Points {
  const groups = Map.groupBy(points, ([time]) => Math.floor((time - from) / step));
  return [...groups].map(([at, group]) => [
    from + at * step,
    group.reduce((sum, [, value]) => sum + value, 0) / group.length,
  ]);
}

export async function readHistory(lab: KumaLab, { item, field, from, to, step }: Wanted): Promise<Points> {
  if (wayOf(lab) !== 'session' || (field !== 'up' && field !== 'responseTime')) return [];
  const hours = Math.max(1, Math.ceil((Date.now() - from) / HOUR));
  const id = Number(item.id);
  const isOld = (await readVersion(lab))?.startsWith('1.');
  const points = isOld
    ? (await ask<Reply & { data: Beat[] }>(lab, 'getMonitorBeats', id, Math.min(hours, WEEK))).data.flatMap((beat) =>
        fromBeat(field, beat),
      )
    : (await ask<Reply & { data: Slice[] }>(lab, 'getMonitorChartData', id, Math.min(hours, YEAR))).data.flatMap(
        (slice) => fromSlice(field, slice),
      );
  return thin(
    points.filter(([time]) => time >= from && time <= to).sort(([a], [b]) => a - b),
    from,
    step,
  );
}
