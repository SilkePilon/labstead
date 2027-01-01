import { useMemo } from 'react';
import { HOUR } from '../../format';
import { useCall, useItems } from '../../live/hooks';
import { serverNow } from '../../live/time';
import { type App, RED } from './lib';

const HOURS = 24;
const MOST = 80;
export interface Restarting {
  app: App;
  count: number;
  last: number;
  why?: string;
}
export function useRestarts() {
  const { items: apps, state } = useItems('app');
  const { items: events } = useItems('event');
  const counted = [...apps]
    .filter((app) => (app.restarts ?? 0) > 0)
    .sort((a, b) => b.restarts! - a.restarts!)
    .slice(0, MOST);
  const from = Math.floor(serverNow() / HOUR) * HOUR - (HOURS - 1) * HOUR;
  const of = counted
    .map(({ id }) => id)
    .sort()
    .map((id) => ({ kind: 'app', id, field: 'restarts' }));
  const { data } = useCall('series.sums', of.length ? { of, from, by: 'hour' } : null, {
    every: 60_000,
    fresh: 30_000,
  });
  return useMemo(() => {
    const byId = new Map(apps.map((app) => [app.id, app]));
    const hours = Array.from({ length: HOURS }, (_, i) => ({ time: from + i * HOUR, broken: 0, other: 0 }));
    const list: Restarting[] = [];
    for (const { id, list: buckets } of data ?? []) {
      const app = byId.get(id);
      if (!app) continue;
      let count = 0;
      let last = 0;
      for (const { time, sum } of buckets) {
        const hour = hours[Math.round((time - from) / HOUR)];
        if (!sum || !hour) continue;
        count += sum;
        last = time;
        hour[app.state === 'down' ? 'broken' : 'other'] += sum;
      }
      if (!count) continue;
      const event = events
        .filter((one) => one.app === id && (one.type === 'restart' || one.type === 'crash') && one.at >= from)
        .sort((a, b) => b.at - a.at)[0];
      list.push({ app, count, last: event?.at ?? last, why: app.problem ?? event?.reason });
    }
    list.sort((a, b) => b.count - a.count || a.app.name.localeCompare(b.app.name));
    return {
      state: of.length ? (data ? 'ready' : 'loading') : state,
      hours,
      list,
      total: list.reduce((sum, { count }) => sum + count, 0),
      stacks: hours.map(({ time, broken, other }) => ({
        key: String(time),
        parts: [
          { value: broken, tone: RED },
          { value: other, tone: 'tint' },
        ],
      })),
    };
  }, [data, apps, events, from, state]);
}
