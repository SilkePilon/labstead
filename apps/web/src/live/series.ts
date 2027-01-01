import type { Series, SeriesPoint } from '@labstead/protocol';
import { useEffect, useMemo, useState } from 'react';
import { faultOf, run } from './call';
import { type ReadState, useLost } from './hooks';
import { serverNow } from './time';

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const periods = { hour: HOUR, day: DAY, week: 7 * DAY, month: 30 * DAY } as const;
export type Period = keyof typeof periods;
export interface Target {
  kind: string;
  id: string;
  field: string;
}
export type Values = (number | null)[];
export interface Drawn {
  state: ReadState;
  values: Values[];
  from: number;
  to: number;
  fault?: string;
}

export function spread(points: readonly SeriesPoint[], step: number, from: number, to: number, count: number): Values {
  const wide = (to - from) / Math.max(1, count - 1);
  const reach = Math.max(step, wide) * 2.5;
  const known = points.filter((point): point is [number, number, number?, number?] => point[1] !== null);
  let at = 0;
  return Array.from({ length: count }, (_, i) => {
    const time = from + i * wide;
    while (at < known.length && known[at]![0] < time) at++;
    const after = known[at];
    const before = known[at - 1];
    if (after && before && after[0] - before[0] <= reach)
      return before[1] + ((after[1] - before[1]) * (time - before[0])) / (after[0] - before[0]);
    const near = [before, after]
      .filter((point) => point !== undefined)
      .sort((a, b) => Math.abs(a[0] - time) - Math.abs(b[0] - time))[0];
    return near && Math.abs(near[0] - time) <= reach / 4 ? near[1] : null;
  });
}

export function bucket(points: readonly SeriesPoint[], from: number, to: number, count: number): Values {
  const sums = Array.from({ length: count }, () => [0, 0] as [number, number]);
  for (const [time, value] of points) {
    const sum = sums[Math.min(count - 1, Math.floor(((time - from) / (to - from)) * count))];
    if (value === null || time < from || time > to || !sum) continue;
    sum[0] += value;
    sum[1]++;
  }
  return sums.map(([sum, n]) => (n ? sum / n : null));
}

interface Wish {
  of: Target[];
  from: number;
  to?: number;
  points: number;
  done: (list: Series[]) => void;
  fail: (error: unknown) => void;
}
const MOST = 80;
const idOf = ({ kind, id, field }: Target) => `${kind} ${id} ${field}`;
let wishes: Wish[] = [];
async function grant(group: Wish[]) {
  const { from, to, points } = group[0]!;
  const all = [...new Map(group.flatMap((wish) => wish.of).map((target) => [idOf(target), target])).values()];
  try {
    const parts = await Promise.all(
      Array.from({ length: Math.ceil(all.length / MOST) }, (_, i) =>
        run('series.read', { of: all.slice(i * MOST, (i + 1) * MOST), from, to, points }),
      ),
    );
    for (const wish of group) wish.done(parts.flat());
  } catch (error) {
    for (const wish of group) wish.fail(error);
  }
}
export function readSeries(of: Target[], from: number, to: number | undefined, points: number) {
  return new Promise<Series[]>((done, fail) => {
    if (!wishes.length)
      queueMicrotask(() => {
        const groups = Map.groupBy(wishes, (wish) => `${wish.from} ${wish.to} ${wish.points}`);
        wishes = [];
        for (const group of groups.values()) void grant(group);
      });
    wishes.push({ of, from, to, points, done, fail });
  });
}

const kept = new Map<string, Drawn & { at: number }>();
const KEPT = 80;
export function useSeriesOf(of: Target[], period: Period | number, points = 140, whole = false): Drawn {
  const length = typeof period === 'number' ? period : periods[period];
  const key = `${of.map(idOf).join()} ${length} ${points} ${whole}`;
  const every = Math.min(300_000, Math.max(15_000, length / points));
  const lost = useLost();
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!of.length || lost) return;
    let gone = false;
    const load = async () => {
      const to = Math.ceil(serverNow() / 5000) * 5000;
      const from = to - length;
      let next: Drawn;
      try {
        const list = new Map((await readSeries(of, from, to, points)).map((series) => [idOf(series), series]));
        const values = of.map((target) => {
          const series = list.get(idOf(target));
          if (!series) return Array<null>(points).fill(null);
          return whole ? bucket(series.points, from, to, points) : spread(series.points, series.step, from, to, points);
        });
        next = { state: 'ready', values, from, to };
      } catch (error) {
        next = { ...(kept.get(key) ?? { values: [], from, to }), state: 'lost', fault: faultOf(error) };
      }
      kept.delete(key);
      kept.set(key, { ...next, at: Date.now() });
      if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
      if (!gone) redraw((n) => n + 1);
    };
    const old = kept.get(key);
    if (old?.state !== 'ready' || Date.now() - old.at > every) void load();
    const timer = setInterval(() => document.visibilityState === 'visible' && void load(), every);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [key, lost]);
  const now = kept.get(key);
  return useMemo(
    () =>
      now ?? {
        state: of.length ? 'loading' : 'none',
        values: of.map(() => []),
        from: serverNow() - length,
        to: serverNow(),
      },
    [now, key],
  );
}
export function useSeries(kind: string, id: string | undefined, field: string, period: Period | number, points = 140) {
  const { values, ...rest } = useSeriesOf(id ? [{ kind, id, field }] : [], period, points);
  return { ...rest, values: values[0] ?? [] };
}

const MINUTE = HOUR / 60;
const spans = [15 * MINUTE, HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY];
export function spanKnown({ state, values, from, to }: Drawn): number {
  if (state !== 'ready' || !values.length) return DAY;
  const firsts = values.map((own) => own.findIndex((value) => value !== null)).filter((at) => at >= 0);
  const points = values[0]!.length;
  const known = firsts.length ? ((points - Math.min(...firsts)) / points) * (to - from) : 0;
  return spans.find((span) => span >= known) ?? DAY;
}
export function useKnownOf(of: Target[]): Drawn & { span: number } {
  const span = spanKnown(useSeriesOf(of, DAY));
  return { ...useSeriesOf(of, span), span };
}
