import type { Any } from '../../_media/api.ts';
import { type Alert, readSince } from './api.ts';

const KEY = 'attacks';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const PAST = 7 * DAY;

interface Count {
  total: number;
  last: number;
  at: number;
}

const newest = (alerts: Alert[], last = 0) => alerts.reduce((highest, { id }) => Math.max(highest, id), last);

export async function countAttacks(lab: Any): Promise<number> {
  const before = await lab.keep.get<Count>(KEY);
  const at = Date.now();
  const alerts = await readSince(lab, before?.at ?? at - DAY);
  const restarted = before && alerts.length > 0 && newest(alerts) < before.last;
  const fresh = before && !restarted ? alerts.filter(({ id }) => id > before.last) : alerts;
  const total = (before?.total ?? 0) + fresh.length;
  await lab.keep.set(KEY, { total, last: newest(fresh, restarted ? 0 : before?.last), at });
  return total;
}

export async function readPast(lab: Any): Promise<[number, number][]> {
  const now = await lab.keep.get<Count>(KEY);
  if (!now) return [];
  const times = (await readSince(lab, Date.now() - PAST)).map(({ created_at }) => Date.parse(created_at));
  return [
    [Date.now() - PAST, now.total - times.length],
    ...times.sort((a, b) => a - b).map((time, at): [number, number] => [time, now.total - times.length + at + 1]),
  ];
}
