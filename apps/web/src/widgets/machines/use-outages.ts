import { useMemo } from 'react';
import { DAY, MINUTE } from '../../format';
import { useCall, useItems } from '../../live/hooks';

export interface Outage {
  id: string;
  name: string;
  at: number;
  endedAt?: number;
}
const DAYS = 90;
const ofLine = /internet|provider|power|isp\b/i;
export function useOutages(most = 20): Outage[] {
  const { items } = useItems('event');
  const { data } = useCall('issues.past', { days: DAYS, kind: 'internet', limit: 100 }, { fresh: 60_000 });
  return useMemo(() => {
    const own = items
      .filter(
        (event) =>
          event.type === 'outage' &&
          event.app === undefined &&
          event.machine === undefined &&
          ofLine.test(`${event.id} ${event.name}`),
      )
      .map(({ id, name, at, endedAt }): Outage => ({ id, name, at, endedAt }));
    const past = (data ?? [])
      .filter(({ rule }) => rule.endsWith('.offline'))
      .map(({ id, since, ended }): Outage => ({ id, name: 'Internet outage', at: since, endedAt: ended ?? undefined }));
    const known = (one: Outage) => own.some((other) => Math.abs(other.at - one.at) < 10 * MINUTE);
    return [...own, ...past.filter((one) => !known(one))]
      .filter(({ at }) => at > Date.now() - 400 * DAY)
      .sort((a, b) => b.at - a.at)
      .slice(0, most);
  }, [items, data, most]);
}
