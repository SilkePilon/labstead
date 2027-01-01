import type { Ability, Item, Kind, Source } from '@labstead/sdk';
import type { Core, Provider } from '../core.ts';
import type { Connections } from './connections.ts';

const hasPart = (value: unknown) => value !== undefined && value !== null;

export const createAbilities = (core: Core, connections: () => Connections) => {
  const offers = (kind: string, ability: Ability, { plugin, connection }: Source) => {
    const runner = connections().runners.get(connection);
    if (!runner?.isReady) return false;
    const entry = runner.shelved.entry;
    return entry.abilities[ability]?.includes(kind) === true && core.plugins.state(plugin)?.rights[ability] !== 'block';
  };
  const may = (item: Item, source: Source, name: string) =>
    !core.items.view(item.kind, item.id, source.connection)?.cannot?.includes(name);
  return {
    able(kind: string | Kind, id: string, ability: Ability): Source | undefined {
      const name = typeof kind === 'string' ? kind : kind.id;
      const item = core.items.one(name, id);
      return item?.from.find((source) => offers(name, ability, source) && may(item, source, ability));
    },
    providers: (what: Provider) =>
      [...connections().runners.values()]
        .filter((runner) => runner.isReady && hasPart(runner.shelved.plugin[what]))
        .map(({ id, stored }) => ({ plugin: stored.plugin, connection: id })),
  };
};
