import { useMemo } from 'react';
import { DAY, HOUR } from '../format';
import { useCall } from '../live/hooks';
import { type Period, periods, type Target } from '../live/series';
import { serverNow } from '../live/time';

const parts: Record<Period, 'hour' | 'day'> = { hour: 'hour', day: 'hour', week: 'hour', month: 'day' };
const MOST = 80;
export function useRises(of: Target[], period: Exclude<Period, 'hour'>) {
  const by = parts[period];
  const step = by === 'hour' ? HOUR : DAY;
  const now = Math.floor(serverNow() / step) * step;
  const from = now - periods[period] + step;
  const { data, state } = useCall('series.sums', of.length ? { of: of.slice(0, MOST), from, by } : null, {
    every: 300_000,
    fresh: 60_000,
  });
  return useMemo(() => {
    const count = Math.round(periods[period] / step);
    const values = Array.from({ length: count }, (_, i): number | null => {
      const known = (data ?? []).flatMap(({ list }) => list[i]?.sum ?? []);
      return known.length ? known.reduce((sum, value) => sum + value, 0) : null;
    });
    const known = values.filter((value) => value !== null);
    return {
      state,
      values,
      step,
      from,
      to: from + count * step,
      total: known.length ? known.reduce((sum, value) => sum + value, 0) : undefined,
    };
  }, [data, state, period, from]);
}
