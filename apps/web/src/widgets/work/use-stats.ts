import { useMemo } from 'react';
import type { Format } from '../../format';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { type Source, useSources } from '../source';

export type Stat = ItemOf<'stat'>;
const LAST = 99;
export const byOrder = (a: Stat, b: Stat) => (a.order ?? LAST) - (b.order ?? LAST) || a.name.localeCompare(b.name);
export const statText = ({ value }: Stat, format: Format) => format.parts.count(value).join('');
const single = /^([a-z ]{2,}?)(?<!ie|s)s$/;
export const unitText = ({ unit, name, value }: Stat) => {
  const text = unit ?? name.toLowerCase();
  return value === 1 ? text.replace(single, '$1') : text;
};
export const unitOf = (stat: Stat) =>
  stat.unit && stat.unit.toLowerCase() !== stat.name.toLowerCase() ? unitText(stat) : undefined;
export function useStats() {
  const { items, state } = useItems('stat');
  const { of } = useSources(items);
  return useMemo(() => {
    const owners = new Map<string, { owner: Source; stats: Stat[] }>();
    for (const stat of items) {
      const owner = of(stat);
      if (!owner) continue;
      const group = owners.get(owner.id) ?? { owner, stats: [] };
      group.stats.push(stat);
      owners.set(owner.id, group);
    }
    const groups = [...owners.values()]
      .map(({ owner, stats }) => ({ id: owner.id, owner, stats: stats.sort(byOrder) }))
      .sort((a, b) => a.owner.name.localeCompare(b.owner.name));
    return { state, items, groups, ownerOf: of };
  }, [items, of, state]);
}
