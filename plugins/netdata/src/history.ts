import type { Item } from '@labstead/sdk';
import type { Any } from '../../_media/api.ts';
import { query } from './query.ts';
import { type Source, sources } from './values.ts';

interface Asked {
  item: Item;
  field: string;
  from: number;
  to: number;
  step: number;
}
const MOST_POINTS = 2000;

export async function readHistory(lab: Any, { item, field, from, to, step }: Asked): Promise<[number, number][]> {
  const source = (sources as Record<string, Source | undefined>)[field];
  if (!source) return [];
  const cells = await query(lab, {
    scope_nodes: item.id,
    scope_contexts: source.context,
    scope_labels: source.labels,
    group_by: 'dimension',
    aggregation: source.aggregation,
    after: Math.floor(from / 1000),
    before: Math.floor(to / 1000),
    points: Math.min(MOST_POINTS, Math.max(1, Math.ceil((to - from) / step))),
  });
  const moments = new Map<number, Map<string, number>>();
  for (const { at, names, value } of cells)
    moments.set(at, (moments.get(at) ?? new Map<string, number>()).set(names[0] ?? '', value));
  return [...moments]
    .sort(([a], [b]) => a - b)
    .flatMap(([at, values]): [number, number][] => {
      const value = source.read(values);
      return value === undefined ? [] : [[at, value]];
    });
}
