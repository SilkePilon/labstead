import type { Series } from '@labstead/protocol';
import type { Item, Kind } from '@labstead/sdk';
import { numberOf, type ReadTools, type RecipeSource, sourceOf } from '@labstead/sdk/recipe';
import type { Core } from '../../core.ts';
import { unitsOf } from './clock.ts';
import type { Sight } from './sight.ts';

const MOST = 120;
export async function pastOf(core: Core, source: RecipeSource, ids: string[], now: number): Promise<ReadTools['past']> {
  if (source.past === null || !ids.length) return undefined;
  const of = ids.slice(0, MOST).map((id) => ({ kind: source.kind, id, field: source.field }));
  const list = await core.series.read(of, now - source.past, now, 120);
  const byId = new Map(list.map((one: Series) => [one.id, one.points]));
  return (id) => byId.get(id);
}

export const readTools = (core: Core, sight: Sight, now: number, past?: ReadTools['past']): ReadTools => ({
  now,
  units: unitsOf(core.settings.get()),
  kindOf: sight.kindOf,
  nameOf: sight.nameOf,
  ...(past ? { past } : {}),
});

export interface Column {
  source: RecipeSource;
  value(item: Item): number | null;
}
export async function columnOf(
  core: Core,
  sight: Sight,
  kind: Kind,
  name: string,
  items: Item[],
  period: string | undefined,
  now: number,
): Promise<Column | string> {
  const source = sourceOf(`${kind.id}.${name}`, sight.kindOf, period);
  if (typeof source === 'string') return source;
  const past = await pastOf(
    core,
    source,
    items.map((item) => item.id),
    now,
  );
  const tools = readTools(core, sight, now, past);
  return { source, value: (item) => numberOf(item, source, tools) };
}
