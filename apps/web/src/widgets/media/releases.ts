import { useMemo } from 'react';
import { DAY, type Format, useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { serverNow } from '../../live/time';
import { useSources } from '../source';

export type Release = ItemOf<'release'>;
export function useReleases() {
  const format = useFormat();
  const { items, state } = useItems('release');
  const sources = useSources(items);
  const today = format.dayKey(serverNow());
  const list = useMemo(
    () =>
      items
        .filter(({ releasedAt }) => format.dayKey(releasedAt) >= today)
        .sort((a, b) => a.releasedAt - b.releasedAt || a.name.localeCompare(b.name)),
    [items, today, format],
  );
  const week = list.filter(({ releasedAt }) => releasedAt < serverNow() + 7 * DAY).length;
  return { list, week, state, sources };
}
export const hourOf = (release: Release, format: Format) => (release.allDay ? '' : format.clock(release.releasedAt));
export const shortDay = (time: number, format: Format) =>
  format.daysFrom(time) === 0 ? 'Today' : format.weekday(time).slice(0, 3);
export const longDay = (time: number, format: Format) => {
  const away = format.daysFrom(time);
  return `${away === 0 ? 'Today' : away === 1 ? 'Tomorrow' : format.weekday(time)}, ${format.longDate(time)}`;
};
