import { useEffect, useMemo, useReducer } from 'react';
import { Trace } from '../dither/feed';
import { useLost } from './hooks';
import { readSeries, spread, type Target, type Values } from './series';
import { serverNow } from './time';

const WINDOW = 20 * 60_000;
const POINTS = 241;
const traces = new Map<string, Trace>();

export const sumOf = (values: Values) =>
  values.every((value) => value === null) ? null : values.reduce<number>((sum, value) => sum + (value ?? 0), 0);

function gapOf(times: number[]) {
  const gaps = times.slice(1).map((time, i) => time - times[i]!);
  return gaps.sort((a, b) => a - b)[gaps.length >> 1] ?? 5000;
}
async function recall(trace: Trace, of: Target[], mix: (values: Values) => number | null) {
  const to = Math.ceil(serverNow() / 5000) * 5000;
  const from = to - WINDOW;
  const list = await readSeries(of, from, to, POINTS).catch(() => []);
  const some = list.filter((series) => series.points.some((point) => point[1] !== null));
  if (!some.length) return;
  const gap = gapOf(some[0]!.points.flatMap((point) => (point[1] === null ? [] : [point[0]])));
  const count = Math.max(2, Math.round(WINDOW / gap) + 1);
  const lines = of.map(({ kind, id, field }) => {
    const series = some.find((one) => one.kind === kind && one.id === id && one.field === field);
    return series ? spread(series.points, Math.max(series.step, gap), from, to, count) : Array<null>(count).fill(null);
  });
  const now = serverNow();
  trace.fill(
    Array.from(
      { length: count },
      (_, i) => [from + (i * WINDOW) / (count - 1), mix(lines.map((line) => line[i] ?? null))] as const,
    ).filter(([time]) => time <= now),
    gap,
  );
}

export interface LiveOptions {
  past?: Target[];
  mix?: (values: Values) => number | null;
  floor?: number;
}
export function useLiveValue(
  key: string,
  value: number | null | undefined,
  { past = [], mix = sumOf, floor }: LiveOptions = {},
) {
  const lost = useLost();
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const trace = useMemo(() => {
    const old = traces.get(key);
    if (old) return old;
    const made = new Trace(serverNow, floor);
    traces.set(key, made);
    return made;
  }, [key]);
  const known = typeof value === 'number';

  useEffect(() => {
    if (lost) return void trace.cut(serverNow());
    let gone = false;
    const stale = trace.empty || (!trace.followed && serverNow() - trace.left > trace.every * 3000);
    trace.followed++;
    if (stale && past.length)
      void recall(trace, past, mix).then(() => {
        if (known) trace.push(serverNow(), value);
        if (!gone) redraw();
      });
    return () => {
      gone = true;
      if (--trace.followed === 0) trace.left = serverNow();
    };
  }, [trace, lost, past.length]);
  useEffect(() => {
    if (known && !lost) trace.push(serverNow(), value);
  }, [trace, value, lost]);
  return { now: known ? value : null, feed: trace };
}
export const useLiveField = (
  kind: string,
  id: string | undefined,
  field: string,
  value: number | null | undefined,
  floor?: number,
) => useLiveValue(`${kind} ${id} ${field}`, value, { past: id ? [{ kind, id, field }] : [], floor });
