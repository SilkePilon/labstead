import type { Waiting } from '@labstead/protocol';
import { HOUR } from '../format';
import { useCall, useItems, useSettings } from '../live/hooks';
import { serverNow } from '../live/time';

const DAYS = 14;
const MOST = 80;
export interface Typical {
  from: number;
  values: number[];
  peak: number;
  quiet: number;
}
export function typicalDay(
  buckets: readonly { time: number; sum: number | null }[],
  hourOf: (time: number) => number,
  now: number,
): Typical | null {
  const perHour = new Map<number, Map<number, number>>();
  for (const { time, sum } of buckets) {
    if (sum === null) continue;
    const hour = hourOf(time);
    const own = perHour.get(hour) ?? new Map<number, number>();
    own.set(time, (own.get(time) ?? 0) + sum);
    perHour.set(hour, own);
  }
  if (perHour.size < 24) return null;
  const mean = (hour: number) => {
    const list = [...perHour.get(hour)!.values()];
    return list.reduce((sum, value) => sum + value, 0) / list.length;
  };
  const from = Math.floor(now / HOUR) * HOUR;
  const times = Array.from({ length: 25 }, (_, i) => from + i * HOUR);
  const values = times.map((time) => mean(hourOf(time)));
  const peak = Math.max(...values);
  if (peak <= 0) return null;
  return { from, values, peak, quiet: times[values.slice(0, 24).indexOf(Math.min(...values.slice(0, 24)))]! };
}

export function useTypical({ target, affects }: Pick<Waiting, 'target' | 'affects'>): Typical | null {
  const routes = useItems('route').items.filter(({ requests }) => requests !== undefined);
  const { timeZone } = useSettings().units;
  const of = (app: string) => routes.filter((route) => route.app === app);
  const own = target.kind === 'app' ? of(target.id) : [];
  const near = own.length || target.kind !== 'app' ? [] : affects.flatMap((id) => of(id));
  const used = (target.kind === 'app' || target.kind === 'site' ? (own.length ? own : near) : routes).slice(0, MOST);
  const hour = Math.floor(serverNow() / HOUR) * HOUR;
  const { data } = useCall(
    'series.sums',
    used.length
      ? {
          of: used.map(({ id }) => ({ kind: 'route', id, field: 'requests' })),
          from: hour - DAYS * 24 * HOUR,
          to: hour,
          by: 'hour',
        }
      : null,
    { fresh: HOUR },
  );
  if (!data || !used.length) return null;
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' });
  return typicalDay(
    data.flatMap(({ list }) => list),
    (time) => Number(clock.format(time)),
    serverNow(),
  );
}
