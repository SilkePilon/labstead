import { useMemo } from 'react';
import { useItems } from '../../live/hooks';
import { type AnyItem, actionsFor, type ItemOf, type Offer } from '../../live/kinds';

export type Synced = ItemOf<'gitops'>;
export const isBroken = ({ health }: Synced) => health === 'failed';
export const isOff = ({ state }: Synced) => state === 'outOfSync';
const rank = (one: Synced) =>
  isBroken(one) ? 0 : isOff(one) ? 1 : one.health === 'degraded' ? 2 : one.state === 'syncing' ? 3 : 4;
export function useSync() {
  const { items, state } = useItems('gitops');
  const changes = useItems('change').items;
  return useMemo(() => {
    const newest = new Map<string, number>();
    for (const { app, at } of changes) if (app) newest.set(app, Math.max(newest.get(app) ?? 0, at));
    const list = [...items].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'en', { numeric: true }));
    return {
      state,
      list,
      off: list.filter(isOff),
      broken: list.filter(isBroken),
      checkedAt: Math.max(0, ...items.map(({ syncedAt }) => syncedAt ?? 0)) || undefined,
      changedAt: (one: Synced) => newest.get(one.app ?? one.id),
    };
  }, [items, state, changes]);
}
export const offerOf = (one: Synced, id: string): Offer | undefined =>
  actionsFor(one as unknown as AnyItem).find((action) => action.id === id);
