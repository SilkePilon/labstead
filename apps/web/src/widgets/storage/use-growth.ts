import { growth, type Point } from '@labstead/sdk';
import { useMemo } from 'react';
import { DAY } from '../../format';
import { useItems } from '../../live/hooks';
import { outermost } from '../../live/lab';
import { type Target, useSeriesOf, type Values } from '../../live/series';
import { pointsOf } from './use-volumes';

const PAST = 90;
const AHEAD = 40;
export function useGrowth() {
  const { items: pools, state } = useItems('pool');
  const { items: machines } = useItems('machine');
  const pooled = new Set(pools.map(({ machine }) => machine));
  const disks = [
    ...pools.map(({ id, used, size }) => ({ kind: 'pool', id, field: 'used', used, size })),
    ...outermost(machines)
      .filter((one) => !pooled.has(one.id) && one.diskUsed !== undefined && one.diskSize)
      .map(({ id, diskUsed, diskSize }) => ({
        ...{ kind: 'machine', id, field: 'diskUsed' },
        used: diskUsed!,
        size: diskSize!,
      })),
  ];
  const series = useSeriesOf(
    disks.map(({ kind, id, field }): Target => ({ kind, id, field })),
    PAST * DAY,
    PAST + 1,
  );
  return useMemo(() => {
    const used = disks.reduce((sum, one) => sum + one.used, 0);
    const size = disks.reduce((sum, one) => sum + one.size, 0);
    const rates = disks.map((_, i) => growth(pointsOf(series, series.values[i] ?? []))?.perDay);
    const known = rates.some((rate) => rate !== undefined);
    const perDay = known ? rates.reduce<number>((sum, rate) => sum + (rate ?? 0), 0) : undefined;
    const fullIn = perDay !== undefined && perDay > 0 && size > used ? ((size - used) / perDay) * DAY : undefined;
    const filled = disks.map(({ used: now }, i) => {
      const values = series.values[i] ?? [];
      const first = values.find((value) => value !== null) ?? now;
      let last = first;
      return values.map((value) => (last = value ?? last));
    });
    const starts = disks.map((_, i) => (series.values[i] ?? []).findIndex((value) => value !== null));
    const start = Math.min(...starts.filter((at) => at >= 0));
    const past: Values = Array.from({ length: PAST + 1 }, (_, at) =>
      at < start ? null : filled.reduce((sum, values) => sum + (values[at] ?? 0), 0),
    );
    const ahead = perDay === undefined ? [] : Array.from({ length: AHEAD }, (_, i) => used + perDay * (i + 1));
    const all: Values = [...past, ...ahead];
    const low = Math.min(...all.flatMap((value) => value ?? []));
    const high = Math.max(...all.flatMap((value) => value ?? []));
    const span = Math.max(high - low, size * 0.004);
    const room = span * 0.9;
    return {
      state: disks.length > 0 && series.state === 'loading' ? series.state : state,
      some: disks.length > 0,
      used,
      size,
      perDay,
      fullIn,
      values: all.map((value) => (value === null ? null : value - low + room)),
      top: (span + room) * 1.25,
      ahead: ahead.length / all.length,
      points: past.flatMap((value, i): Point[] => (value === null ? [] : [[i, value]])),
    };
  }, [pools, machines, series, state]);
}
