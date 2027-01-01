import type { SeriesSums } from '@labstead/protocol';
import { useMemo, useRef } from 'react';
import { HOUR, useFormat } from '../format';
import { useCall } from '../live/hooks';
import type { Target } from '../live/series';
import { serverNow } from '../live/time';

const MOST = 80;
const DAY_HOURS = 24;
const keyOf = (kind: string, id: string, field: string) => `${kind} ${id} ${field}`;

export interface Gains {
  loading: boolean;
  from: number;
  total: (kind: string, id: string, field: string) => number | null;
  hours: (kind: string, id: string, field: string) => (number | null)[];
}
export function useGains(of: Target[], since: 'day' | 'today' = 'day'): Gains {
  const format = useFormat();
  const hour = Math.floor(serverNow() / HOUR) * HOUR;
  const from = useMemo(() => {
    if (since === 'day') return hour - (DAY_HOURS - 1) * HOUR;
    const today = format.dayKey(serverNow());
    let first = hour;
    for (let back = 1; back < DAY_HOURS + 1 && format.dayKey(hour - back * HOUR) === today; back++)
      first = hour - back * HOUR;
    return first;
  }, [hour, since, format]);
  const input = of.length ? { of: of.slice(0, MOST), from, by: 'hour' as const } : null;
  const { data, state } = useCall('series.sums', input, { every: 300_000, fresh: 60_000 });
  const last = useRef<SeriesSums[]>(undefined);
  if (data) last.current = data;
  const shown = data ?? last.current;
  return useMemo(() => {
    const all = new Map(shown?.map((one) => [keyOf(one.kind, one.id, one.field), one.list.map(({ sum }) => sum)]));
    const hours: Gains['hours'] = (...target) => all.get(keyOf(...target)) ?? [];
    return {
      loading: state === 'loading' && shown === undefined,
      from,
      hours,
      total: (...target) => {
        const known = hours(...target).filter((sum) => sum !== null);
        return known.length ? known.reduce((sum, value) => sum + value, 0) : null;
      },
    };
  }, [shown, from, state === 'loading']);
}
