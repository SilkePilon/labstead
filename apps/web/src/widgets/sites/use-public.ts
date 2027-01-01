import { useMemo } from 'react';
import { DAY } from '../../format';
import { useItems, useSettings } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { serverNow } from '../../live/time';
import { useById } from '../machines/lib';
import { useOfferOf } from '../offers';

export type Route = ItemOf<'route'>;
const IDLE = 30;
export interface Open {
  id: string;
  app?: string;
  name: string;
  logo?: string;
  routes: Route[];
  usedAt?: number;
  idle: boolean;
}
export function usePublic() {
  const { items, state } = useItems('route');
  const apps = useById('app');
  const limit = useSettings()?.limits.unused ?? IDLE;
  const offerOf = useOfferOf();
  const list = useMemo(() => {
    const open = items.filter(({ reach }) => reach === 'public');
    return [...Map.groupBy(open, (route) => route.app ?? `route ${route.id}`)]
      .map(([id, routes]): Open => {
        const first = routes[0]!;
        const app = first.app === undefined ? undefined : apps.get(first.app);
        const times = routes.flatMap(({ outsideUsedAt }) => outsideUsedAt ?? []);
        const usedAt = times.length === routes.length ? Math.max(...times) : undefined;
        return {
          id,
          app: app?.id,
          name: app?.name ?? first.name,
          logo: app?.logo ?? first.logo,
          routes,
          usedAt,
          idle: usedAt !== undefined && serverNow() - usedAt > limit * DAY,
        };
      })
      .sort(
        (a, b) => Number(b.idle) - Number(a.idle) || (a.idle ? a.usedAt! - b.usedAt! : a.name.localeCompare(b.name)),
      );
  }, [items, apps, limit]);
  const closable = (one: Open) => one.routes.filter((route) => offerOf(route, 'makePrivate'));
  return { list, idle: list.filter(({ idle }) => idle), closable, state };
}
