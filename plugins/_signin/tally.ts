import type { Any } from '../_media/api.ts';

const KEY = 'tally';
const MOST_NAMES = 50;
const MOST_FAILED = 20;

export interface Attempt {
  id: string;
  at: number;
  ok: boolean;
  user?: string;
  address?: string;
  app?: string;
}
export interface Totals {
  signIns: number;
  failures: number;
}
interface Tally extends Totals {
  at: number;
  ids: string[];
  failed: Attempt[];
}

const isNew = ({ at, ids }: Tally, one: Attempt) => one.at > at || (one.at === at && !ids.includes(one.id));

export async function countAttempts(
  lab: Any,
  read: (since: number | undefined) => Promise<Attempt[]>,
  start: (found: Attempt[]) => Totals | Promise<Totals>,
): Promise<Tally> {
  const before = await lab.keep.get<Tally>(KEY);
  const found = await read(before?.at);
  const fresh = before ? found.filter((one) => isNew(before, one)) : found;
  if (before && !fresh.length) return before;
  const at = fresh.reduce((latest, one) => Math.max(latest, one.at), before?.at ?? 0);
  const last = fresh.filter((one) => one.at === at).map(({ id }) => id);
  const rise = (ok: boolean) => fresh.filter((one) => one.ok === ok).length;
  const totals = before
    ? { signIns: before.signIns + rise(true), failures: before.failures + rise(false) }
    : await start(fresh);
  const failed = [...fresh.filter(({ ok }) => !ok), ...(before?.failed ?? [])]
    .sort((a, b) => b.at - a.at)
    .slice(0, MOST_FAILED);
  const now = { ...totals, at, ids: before?.at === at ? [...before.ids, ...last] : last, failed };
  await lab.keep.set(KEY, now);
  return now;
}

const plain = (address: string | undefined) => address?.replace(/^::ffff:/, '');

export const attemptsOf = ({ signIns, failures, failed }: Tally) => ({
  signIns,
  failures,
  failedAt: failed[0]?.at,
  failed: failed.map(({ at, user, address, app }) => ({ at, user, address: plain(address), app })),
});

export async function pastTotals(
  lab: Any,
  field: string,
  buckets: [start: number, count: number][],
  span: number,
): Promise<[time: number, value: number][]> {
  const now = await lab.keep.get<Tally>(KEY);
  if (!now || (field !== 'signIns' && field !== 'failures')) return [];
  let value = now[field];
  const points: [number, number][] = [];
  for (const [start, count] of [...buckets].sort(([a], [b]) => b - a)) {
    points.push([Math.min(start + span, Date.now()), value]);
    value = Math.max(0, value - count);
    points.push([start, value]);
  }
  return points.reverse();
}

export const withoutTwoStep = (names: string[]) => ({
  unsafe: names.length,
  unsafeUsers: [...names].sort((a, b) => a.localeCompare(b)).slice(0, MOST_NAMES),
});
