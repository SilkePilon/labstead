import type { UpdateEffect, UpdateTarget } from '@labstead/protocol';
import { useMemo } from 'react';
import { DAY, HOUR, MINUTE, useMinute } from '../format';
import { useCall, useItem, useItems } from '../live/hooks';
import { spread, type Values } from '../live/series';
import { serverNow } from '../live/time';

export type Metric = 'memory' | 'errors' | 'response';
export interface Measured {
  from: number;
  mark: number;
  values: Record<Metric, Values>;
  numbers: Record<Metric, [before: number | null, after: number | null]>;
  any: boolean;
  fresh: boolean;
}
const POINTS = 140;
const ERRORS = 40;
const STEP = 5 * MINUTE;
const LAST = 0.995;
const mean = (values: Values) => {
  const known = values.filter((value) => value !== null);
  return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
};
const added = (lists: Values[]): Values =>
  Array.from({ length: POINTS }, (_, i) => {
    const known = lists.flatMap((list) => list[i] ?? []);
    return known.length && known.length === lists.length ? known.reduce((sum, value) => sum + value, 0) : null;
  });

const step = () => Math.ceil(serverNow() / STEP);
function windowOf(at: number, now: number) {
  const to = Math.min(Math.ceil(now / STEP) * STEP, Math.ceil((at + DAY / 2) / STEP) * STEP);
  return { from: to - DAY, to };
}
export function useMeasured(
  target: UpdateTarget,
  machines: readonly string[],
  at: number,
  effect: UpdateEffect | undefined,
): Measured {
  const isApp = target.kind === 'app' || target.kind === 'site';
  useMinute();
  const until = Math.min(step(), Math.ceil((at + DAY / 2) / STEP));
  const { from, to } = useMemo(() => windowOf(at, serverNow()), [at, until]);
  const check = useItems('check').items.find(({ app }) => isApp && app === target.id);
  const errors = useItems('logError')
    .items.filter((one) => isApp && one.app === target.id && one.level === 'error')
    .sort((a, b) => b.lastAt - a.lastAt)
    .slice(0, ERRORS);
  const app = useItem('app', isApp ? target.id : undefined).item;
  const running = app?.state === 'running';
  const places = useItems('machine').items.filter(({ id }) => machines.includes(id));
  const used = places.map((one) => (one.state === 'online' && !one.lost && one.memoryUsed) || null);
  const known = used.length > 0 && used.length === machines.length && used.every((value) => value !== null);
  const now = {
    memory: isApp ? (running && app.memory) || null : known ? used.reduce((sum, value) => sum + value!, 0) : null,
    response: (running && check?.responseTime) || null,
    errors: null,
  };
  const memory = isApp
    ? [{ kind: 'app', id: target.id, field: 'memory' }]
    : machines.map((id) => ({ kind: 'machine', id, field: 'memoryUsed' }));
  const of = [...memory, ...(check ? [{ kind: 'check', id: check.id, field: 'responseTime' }] : [])];
  const lines = useCall('series.read', of.length ? { of, from, to, points: POINTS } : null, { fresh: STEP }).data;
  const sums = useCall(
    'series.sums',
    errors.length
      ? { of: errors.map(({ id }) => ({ kind: 'logError', id, field: 'count' })), from, to, by: 'hour' }
      : null,
    { fresh: STEP },
  ).data;
  return useMemo(() => {
    const read = (kind: string) =>
      (lines ?? [])
        .filter((series) => series.kind === kind)
        .map((series) => spread(series.points, series.step, from, to, POINTS));
    const perHour = (time: number) =>
      (sums ?? []).reduce(
        (sum, { list }) => sum + (list.find((bucket) => bucket.time <= time && time < bucket.time + HOUR)?.sum ?? 0),
        0,
      );
    const wide = DAY / (POINTS - 1);
    const values: Measured['values'] = {
      memory: added(read(isApp ? 'app' : 'machine')),
      response: read('check')[0] ?? [],
      errors: sums
        ? Array.from({ length: POINTS }, (_, i) => (from + i * wide > serverNow() ? null : perHour(from + i * wide)))
        : [],
    };
    const mark = Math.max(0, Math.min(LAST, (at - from) / DAY));
    const cut = Math.round(mark * (POINTS - 1));
    const near = Math.round(POINTS / 8);
    const numberOf = (metric: Metric): [number | null, number | null] =>
      effect?.[metric] ?? [
        mean(values[metric].slice(Math.max(0, cut - near), cut)),
        mean(values[metric].slice(cut + 1, cut + 1 + near)) ?? (serverNow() - at < HOUR ? now[metric] : null),
      ];
    const numbers = { memory: numberOf('memory'), errors: numberOf('errors'), response: numberOf('response') };
    return {
      fresh: serverNow() - at < HOUR,
      from,
      mark,
      values,
      numbers,
      any: Object.values(numbers).some(([before, after]) => before !== null || after !== null),
    };
  }, [lines, sums, from, to, at, effect, isApp, now.memory, now.response]);
}
