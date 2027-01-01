import { forecastOf, type PowerSource, powerParts, powerSources } from '@labstead/sdk';
import { useMemo } from 'react';
import { DAY, HOUR, useFormat } from '../../format';
import { useCall, useItems } from '../../live/hooks';
import { serverNow } from '../../live/time';

export const YEAR_DAYS = 366;
const MOST_OF = 0.8;
const MOST = 80;
const idOf = ({ kind, id }: Pick<PowerSource, 'kind' | 'id'>) => `${kind} ${id}`;

export function usePower() {
  const meters = useItems('powerMeter');
  const machines = useItems('machine');
  const upses = useItems('ups');
  const online = machines.items.filter((machine) => machine.state === 'online');
  const sources = powerSources(
    meters.items,
    online,
    upses.items.filter((one) => one.state === 'online'),
  );
  return {
    state: sources.length ? 'ready' : meters.state === 'none' ? machines.state : meters.state,
    sources,
    watts: sources.length ? sources.reduce((sum, one) => sum + one.power, 0) : undefined,
    parts: powerParts(meters.items, online).sort((a, b) => b.power - a.power),
    ups: upses.items[0],
  };
}

export interface PowerDay {
  time: number;
  kwh: number | null;
}
export function useEnergy(sources: readonly PowerSource[], days: number): { ready: boolean; days: PowerDay[] } {
  const hour = Math.floor(serverNow() / HOUR) * HOUR;
  const of = [...new Set(sources.map(idOf))]
    .sort()
    .slice(0, MOST)
    .map((key) => {
      const [kind, ...id] = key.split(' ');
      return { kind: kind!, id: id.join(' '), field: 'power' };
    });
  const { data } = useCall('series.sums', of.length ? { of, from: hour - days * DAY, by: 'day' } : null, {
    every: 5 * 60_000,
    fresh: 60_000,
  });
  return useMemo(() => {
    const list = data?.[0]?.list.map(({ time }, i): PowerDay => {
      const known = data.flatMap((one) => one.list[i]?.sum ?? []);
      return { time, kwh: known.length ? known.reduce((sum, value) => sum + value, 0) / 1000 : null };
    });
    return { ready: list !== undefined, days: list?.slice(1) ?? [] };
  }, [data]);
}

export interface PowerMonth {
  key: string;
  time: number;
  kwh: number | null;
}
export function useMonths(sources: readonly PowerSource[]) {
  const format = useFormat();
  const { ready, days } = useEnergy(sources, YEAR_DAYS);
  return useMemo(() => {
    const now = serverNow();
    const monthOf = (time: number) => format.dayKey(time).slice(0, 7);
    const groups = Map.groupBy(days, ({ time }) => monthOf(time + HOUR));
    const list: PowerMonth[] = [];
    const lengthOf = (key: string) => new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5)), 0)).getUTCDate();
    for (let time = now; list.length < 12; time -= (Number(format.dayKey(time).slice(8)) + 1) * DAY) {
      const key = monthOf(time);
      const known = (groups.get(key) ?? []).flatMap(({ kwh }) => kwh ?? []);
      list.unshift({ key, time, kwh: known.length ? known.reduce((sum, value) => sum + value, 0) : null });
    }
    const first = groups.get(monthOf(now))?.find(({ kwh }) => kwh !== null)?.time;
    const left = lengthOf(monthOf(now));
    const end = now + (left - Number(format.dayKey(now).slice(8)) + 1) * DAY;
    const soFar = list.at(-1)!.kwh;
    const forecast =
      soFar !== null && first !== undefined && now - first > DAY / 2 ? forecastOf(soFar, first, now, end) : undefined;
    const before = list.at(-2)!;
    const measured = (groups.get(before.key) ?? []).filter(({ kwh }) => kwh !== null).length;
    const last = measured >= lengthOf(before.key) * MOST_OF ? before.kwh : null;
    return { ready, months: list, soFar, forecast, last };
  }, [days, ready, format]);
}
