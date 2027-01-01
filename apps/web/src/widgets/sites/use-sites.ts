import { useMemo } from 'react';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { useGains } from '../gains';
import { countryName } from './places';

export type Site = ItemOf<'site'>;
const counted = ['visitors', 'errors'] as const;
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
export function useSites(only?: string) {
  const { items, state } = useItems('site');
  const list = useMemo(() => {
    const shown = only === undefined ? items : items.filter(({ id }) => id === only);
    return [...shown].sort(
      (a, b) =>
        Number(b.state === 'down') - Number(a.state === 'down') ||
        (b.visitors ?? 0) - (a.visitors ?? 0) ||
        a.name.localeCompare(b.name),
    );
  }, [items, only]);
  const targets = useMemo(
    () =>
      list.flatMap((site) =>
        counted.filter((field) => site[field] !== undefined).map((field) => ({ kind: 'site', id: site.id, field })),
      ),
    [list.map(({ id }) => id).join()],
  );
  const gains = useGains(targets, 'today');
  const visitorsOf = (site: Site) => {
    const places = sum((site.countries ?? []).map(({ visitors }) => visitors));
    const gained = site.visitors === undefined ? null : gains.total('site', site.id, 'visitors');
    return gained === null ? (site.visitors ?? (site.countries ? places : undefined)) : Math.max(gained, places);
  };
  const errorsOf = (site: Site) =>
    site.errors === undefined ? undefined : (gains.total('site', site.id, 'errors') ?? site.errors);
  return { list, state, visitorsOf, errorsOf };
}
export interface Ranked {
  id: string;
  name: string;
  short?: string;
  count: number;
  note?: string;
}
export function useAudience(only?: string) {
  const { list, state, visitorsOf } = useSites(only);
  const countries = useMemo(() => {
    const all = new Map<string, number>();
    for (const { code, visitors } of list.flatMap((site) => site.countries ?? []))
      all.set(code.toUpperCase(), (all.get(code.toUpperCase()) ?? 0) + visitors);
    return [...all]
      .map(([id, count]): Ranked => ({ id, name: countryName(id), count }))
      .filter(({ count }) => count > 0)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [list]);
  const pages = useMemo(
    () =>
      list
        .flatMap((site) =>
          (site.pages ?? []).map(
            ({ path, title, views }): Ranked => ({
              id: `${site.id} ${path}`,
              name: title || path,
              short: path === '/' && list.length > 1 ? site.name : title || path,
              count: views,
              note: site.name,
            }),
          ),
        )
        .sort((a, b) => b.count - a.count),
    [list],
  );
  const known = list.flatMap((site) => visitorsOf(site) ?? []);
  const live = list.flatMap(({ online }) => (online === undefined ? [] : Math.round(online)));
  return {
    list,
    state,
    countries,
    pages,
    today: known.length ? sum(known) : undefined,
    online: live.length ? sum(live) : undefined,
  };
}
