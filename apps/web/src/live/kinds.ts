import type { ActionEntry, KindEntry, PluginEntry } from '@labstead/protocol';
import type { Ability, Item, StandardKinds } from '@labstead/sdk';
import { signal } from '../state/signal';
import { inside } from './session';
import { docOf, listOf } from './topics';

export type StandardKind = keyof StandardKinds & string;
export type ItemOf<K extends string> = K extends StandardKind ? Item<StandardKinds[K]> : AnyItem;
export type AnyItem = Item & { [field: string]: unknown };

const known = signal<{ standard: Record<string, KindEntry> | null }>({ standard: null });
let loading: Promise<void> | null = null;
export const loadKinds = () =>
  (loading ??= import('@labstead/sdk/kinds').then(({ standardKinds }) =>
    known.set({ standard: standardKinds as unknown as Record<string, KindEntry> }),
  ));

const own = (id: string) => {
  for (const plugin of inside()?.catalog ?? []) for (const kind of plugin.kinds) if (kind.id === id) return kind;
  return undefined;
};
export const kindOf = (id: string): KindEntry | undefined => known.get().standard?.[id] ?? own(id);
export function useKinds() {
  const ready = known.use((now) => now.standard !== null);
  if (!ready) void loadKinds();
  return { ready, kindOf };
}

export const isOn = (plugin: string) => listOf('plugins').find((state) => state.id === plugin)?.on ?? false;
const gives = (plugin: PluginEntry, kind: string) => plugin.provides.includes(kind) || plugin.details.includes(kind);
export const providersOf = (kind: string) =>
  (inside()?.catalog ?? []).filter((plugin) => gives(plugin, kind) && isOn(plugin.id));
export const pluginOf = (id: string) => inside()?.catalog.find((plugin) => plugin.id === id);

export const can = (item: Pick<Item, 'kind' | 'from' | 'cannot'>, ability: Ability) =>
  !item.cannot?.includes(ability) &&
  item.from.some(({ plugin }) => pluginOf(plugin)?.abilities[ability]?.includes(item.kind) && isOn(plugin));

const fits = (action: ActionEntry, item: AnyItem) =>
  Object.entries(action.when ?? {}).every(([field, values]) => values.includes(item[field]));
export const isPlain = ({ input }: Pick<ActionEntry, 'input'>) =>
  Object.values(input ?? {}).every((field) => field.optional);
export interface Offer extends ActionEntry {
  plugin: string;
}
export const actionsFor = (item: AnyItem): Offer[] => {
  const seen = new Set<string>();
  const rights = docOf('me')?.can;
  return item.from.flatMap(({ plugin }) =>
    (pluginOf(plugin)?.actions ?? inside()?.actions ?? []).flatMap((action) => {
      const isOffered = action.on === item.kind && !item.cannot?.includes(action.id) && fits(action, item);
      if (!isOffered || seen.has(action.id) || rights?.[action.permission] === 'block') return [];
      seen.add(action.id);
      return [{ ...action, plugin }];
    }),
  );
};
