import type { Item } from '@labstead/sdk';
import { read } from './api.ts';
import { ready } from './basics.ts';
import { memory, nodeOf } from './memory.ts';
import type { ProxmoxLab } from './options.ts';
import { isGuest, ownId, readPlace } from './places.ts';

type Row = { time: number } & Record<string, number | undefined>;
type Point = [time: number, value: number];
type Pick = (row: Row) => number | undefined;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const frames: [name: string, covers: number][] = [
  ['hour', HOUR],
  ['day', DAY],
  ['week', 7 * DAY],
  ['month', 30 * DAY],
  ['year', 360 * DAY],
  ['decade', Number.POSITIVE_INFINITY],
];
const KEPT_FOR = 20_000;

const share: Pick = ({ cpu }) => (cpu === undefined ? undefined : Math.min(100, cpu * 100));
const nodeFields: Record<string, Pick> = {
  cpu: share,
  memoryUsed: (row) => row.memused,
  download: (row) => row.netin,
  upload: (row) => row.netout,
};
const guestFields: Record<string, Pick> = {
  cpu: share,
  memoryUsed: (row) => row.mem,
  diskUsed: (row) => row.disk || undefined,
  download: (row) => row.netin,
  upload: (row) => row.netout,
};
const volumeFields: Record<string, Pick> = { used: (row) => row.used };

function sourceOf(item: Item, id: string): { path: string; fields: Record<string, Pick> } {
  if (item.kind === 'volume') {
    const [, first = '', second] = id.split('/');
    const node = second
      ? first
      : memory.resources.find((entry) => entry.type === 'storage' && entry.storage === first)?.node;
    return { path: `/nodes/${node}/storage/${second ?? first}`, fields: volumeFields };
  }
  const place = readPlace(id);
  return isGuest(place)
    ? { path: `/nodes/${nodeOf(place.vmid)}/${place.type}/${place.vmid}`, fields: guestFields }
    : { path: `/nodes/${place.node}`, fields: nodeFields };
}

const kept = new Map<string, { at: number; rows: Promise<Row[]> }>();
function rowsOf(lab: ProxmoxLab, path: string, timeframe: string): Promise<Row[]> {
  const now = Date.now();
  for (const [key, { at }] of kept) if (now - at > KEPT_FOR) kept.delete(key);
  const key = `${path} ${timeframe}`;
  const known = kept.get(key);
  if (known) return known.rows;
  const rows = read<Row[]>(lab, `${path}/rrddata`, { timeframe, cf: 'AVERAGE' });
  kept.set(key, { at: now, rows });
  rows.catch(() => kept.delete(key));
  return rows;
}

export function frameFor(from: number, now = Date.now(), version = memory.version): string {
  const frame = frames.find(([, covers]) => now - from <= covers)?.[0] ?? 'year';
  return frame === 'decade' && Number.parseInt(version ?? '9', 10) < 9 ? 'year' : frame;
}

export function spread(points: Point[], step: number): Point[] {
  const groups = new Map<number, Point[]>();
  for (const point of points) {
    const slot = Math.floor(point[0] / step) * step;
    groups.set(slot, [...(groups.get(slot) ?? []), point]);
  }
  return [...groups].map(([slot, list]) =>
    list.length === 1 ? list[0]! : [slot, list.reduce((sum, [, value]) => sum + value, 0) / list.length],
  );
}

export async function readHistory(
  lab: ProxmoxLab,
  { item, field, from, to, step }: { item: Item; field: string; from: number; to: number; step: number },
): Promise<Point[]> {
  await ready(lab);
  const { path, fields } = sourceOf(item, ownId(item, lab.connection.id));
  const pick = fields[field];
  if (!pick) return [];
  const rows = await rowsOf(lab, path, frameFor(from));
  const points = rows.flatMap((row): Point[] => {
    const value = pick(row);
    const time = row.time * 1000;
    return value === undefined || time < from || time > to ? [] : [[time, value]];
  });
  return spread(points, step);
}
