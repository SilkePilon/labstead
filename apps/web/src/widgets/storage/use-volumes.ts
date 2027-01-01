import { limits } from '@labstead/protocol';
import { growth, nextSize, type Point } from '@labstead/sdk';
import { useMemo } from 'react';
import { DAY } from '../../format';
import { useItems, useSettings } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { share } from '../../live/lab';
import { type Drawn, useSeriesOf, type Values } from '../../live/series';
import { fullText } from '../machines/words';

export type Volume = ItemOf<'volume'>;
export const PAST_DAYS = 30;
const MOST = 80;
const WEEK = 7 * DAY;
const SLOW = 0.0002;
export const pointsOf = ({ from, to }: Pick<Drawn, 'from' | 'to'>, values: Values): Point[] =>
  values.flatMap((value, i) =>
    value === null ? [] : [[from + ((to - from) * i) / Math.max(1, values.length - 1), value] as const],
  );

export interface Forecast {
  volume: Volume;
  used: number;
  size: number;
  share: number;
  perDay?: number;
  fullIn?: number;
  note: string;
  soon: boolean;
  values: Values;
  to?: number;
}
export const isSized = (volume: Volume) => Boolean(volume.size) && volume.used !== undefined;
export function useForecasts(volumes: readonly Volume[]): Forecast[] {
  const weeks = useSettings().limits.full ?? limits.full;
  const fullest = [...volumes]
    .filter(isSized)
    .sort((a, b) => share(b.used, b.size)! - share(a.used, a.size)!)
    .slice(0, MOST)
    .sort((a, b) => a.id.localeCompare(b.id));
  const series = useSeriesOf(
    fullest.map(({ id }) => ({ kind: 'volume', id, field: 'used' })),
    PAST_DAYS * DAY,
    PAST_DAYS + 1,
  );
  return useMemo(() => {
    const at = new Map(fullest.map(({ id }, i) => [id, i]));
    return volumes
      .filter(isSized)
      .map((volume): Forecast => {
        const values = series.values[at.get(volume.id) ?? -1] ?? [];
        const size = volume.size!;
        const used = volume.used!;
        const rate = growth(pointsOf(series, values), size);
        const grows = rate !== undefined && rate.perDay > size * SLOW * 0.5;
        const fullIn = used >= size ? 0 : grows ? rate.fullIn : undefined;
        return {
          volume,
          used,
          size,
          share: share(used, size)!,
          perDay: rate?.perDay,
          fullIn,
          note: fullText(fullIn) ?? (rate ? 'No growth' : series.state === 'loading' ? '' : 'No forecast yet'),
          soon: fullIn !== undefined && fullIn < weeks * WEEK,
          values,
          to: volume.grows ? nextSize(size, used) : undefined,
        };
      })
      .sort(
        (a, b) => (a.fullIn ?? Number.POSITIVE_INFINITY) - (b.fullIn ?? Number.POSITIVE_INFINITY) || b.share - a.share,
      );
  }, [volumes, series, weeks]);
}
export const useVolumes = () => {
  const { items, state } = useItems('volume');
  return { state, all: items, list: useForecasts(items) };
};
