import type { ActionEntry, Me, PluginEntry, QuestionEntry } from '@labstead/protocol';
import { type FieldInfo, type Item, type Json, labelOf } from '@labstead/sdk';
import type { Core } from '../core.ts';
import { Problem } from '../problem.ts';
import { type OwnActions, ownPlugin } from './own.ts';

export interface Target {
  kind?: string;
  id?: string;
}
export interface Found<Entry> {
  plugin: Pick<PluginEntry, 'id' | 'name'>;
  connection: string;
  entry: Entry;
  item: Item | undefined;
}
type Named = ActionEntry | QuestionEntry;
type Listing<Entry> = (plugin: PluginEntry) => Entry[];

const split = (core: Core, name: string): { plugin: string | undefined; id: string } => {
  const dot = name.indexOf('.');
  const plugin = dot > 0 ? name.slice(0, dot) : undefined;
  return plugin !== undefined && core.plugins.loaded(plugin)
    ? { plugin, id: name.slice(dot + 1) }
    : { plugin: undefined, id: name };
};

const nameOf = (entry: Named) => ('name' in entry ? entry.name : entry.id);

function notNow(item: Item, when: Record<string, unknown[]> | undefined, core: Core): string | undefined {
  for (const [name, allowed] of Object.entries(when ?? {})) {
    const value = (item as unknown as Record<string, Json>)[name];
    if (allowed.some((one) => one === (value ?? null) || (one === null && value === undefined))) continue;
    const field = core.items.kind(item.kind)?.fields[name] as FieldInfo | undefined;
    const shown = field?.states?.[String(value)]?.label ?? field?.choices?.[String(value)] ?? value;
    const state = shown === undefined ? `without ${labelOf(name, field).toLowerCase()}` : String(shown).toLowerCase();
    return `This is not possible while ${item.name} is ${state}`;
  }
  return undefined;
}

export const createFinder = (core: Core, own: OwnActions) => {
  const isReady = (connection: string) => core.plugins.connection(connection)?.state === 'connected';

  function onItem<Entry extends Named>(
    name: string,
    { kind, id }: Required<Target>,
    me: Me,
    listing: Listing<Entry>,
  ): Found<Entry> {
    const wanted = split(core, name);
    const item = core.items.one(kind, id);
    if (!item || !core.access.sees(me, item)) throw new Problem(404, 'missing', 'This item no longer exists');
    let refusal = new Problem(404, 'unknown', `${item.name} does not offer this`);
    for (const source of item.from) {
      if (wanted.plugin !== undefined && source.plugin !== wanted.plugin) continue;
      const plugin = core.plugins.loaded(source.plugin)?.entry;
      const entry = plugin && listing(plugin).find((one) => one.id === wanted.id && one.on === kind);
      if (!plugin || !entry) continue;
      const view = core.items.view(kind, id, source.connection) ?? item;
      const when = 'when' in entry ? notNow(view, entry.when, core) : undefined;
      if (!isReady(source.connection))
        refusal = new Problem(
          503,
          'offline',
          `${core.plugins.connection(source.connection)?.name ?? plugin.name} is not connected`,
        );
      else if (view.cannot?.includes(entry.id))
        refusal = new Problem(409, 'cannot', `The connection of ${plugin.name} is not allowed to do this`);
      else if (core.plugins.state(plugin.id)?.rights[entry.id] === 'block')
        refusal = new Problem(403, 'blocked', `"${nameOf(entry)}" is blocked for ${plugin.name}`);
      else if (when !== undefined) refusal = new Problem(409, 'state', when);
      else return { plugin, connection: source.connection, entry, item };
    }
    throw refusal;
  }

  function alone<Entry extends Named>(
    name: string,
    connection: string | undefined,
    listing: Listing<Entry>,
  ): Found<Entry> {
    const wanted = split(core, name);
    const all = core.plugins
      .connections()
      .filter(
        (one) =>
          (connection === undefined || one.id === connection) &&
          (wanted.plugin === undefined || one.plugin === wanted.plugin),
      );
    let offline: string | undefined;
    for (const one of all) {
      const plugin = core.plugins.loaded(one.plugin)?.entry;
      const entry = plugin && listing(plugin).find(({ id, on }) => id === wanted.id && on === undefined);
      if (!plugin || !entry) continue;
      if (one.cannot?.includes(entry.id))
        throw new Problem(409, 'cannot', `The connection of ${plugin.name} is not allowed to do this`);
      if (core.plugins.state(plugin.id)?.rights[entry.id] === 'block')
        throw new Problem(403, 'blocked', `"${nameOf(entry)}" is blocked for ${plugin.name}`);
      if (isReady(one.id)) return { plugin, connection: one.id, entry, item: undefined };
      offline = one.name;
    }
    if (offline !== undefined) throw new Problem(503, 'offline', `${offline} is not connected`);
    throw new Problem(404, 'unknown', 'There is nothing that can do this');
  }

  const find = <Entry extends Named>(
    name: string,
    { kind, id }: Target,
    me: Me,
    listing: Listing<Entry>,
  ): Found<Entry> => {
    if (kind === undefined || id === undefined) return alone(name, undefined, listing);
    return kind === 'connection' ? alone(name, id, listing) : onItem(name, { kind, id }, me, listing);
  };

  function ownAction(name: string, { kind, id }: Target, me: Me): Found<ActionEntry> | undefined {
    const item = kind === undefined || id === undefined ? undefined : core.items.one(kind, id);
    const source = item?.from.find(({ plugin }) => plugin === ownPlugin.id);
    const wanted = name.replace(`${ownPlugin.id}.`, '');
    const entry = source && own.list().find((one) => one.id === wanted && one.on === kind);
    if (!item || !entry || !core.access.sees(me, item)) return undefined;
    const when = notNow(item, entry.when, core);
    if (when !== undefined) throw new Problem(409, 'state', when);
    return { plugin: ownPlugin, connection: source.connection, entry, item };
  }

  function localInput(fields: Record<string, FieldInfo>, input: Record<string, Json>, connection: string, me: Me) {
    const local = (kind: string, id: string, label: string): string => {
      const item = core.items.one(kind, id);
      if (!item || !core.access.sees(me, item)) throw new Problem(422, 'input', `${label} ${id} does not exist`);
      return item.from.find((source) => source.connection === connection)?.id ?? id;
    };
    return Object.fromEntries(
      Object.entries(input).map(([name, value]) => {
        const field = fields[name]!;
        const label = labelOf(name, field);
        if (field.type === 'ref' && typeof value === 'string') return [name, local(field.kind!, value, label)];
        if (field.type === 'refs') return [name, (value as string[]).map((one) => local(field.kind!, one, label))];
        return [name, value];
      }),
    );
  }

  return {
    action(name: string, target: Target, me: Me): Found<ActionEntry> {
      return ownAction(name, target, me) ?? find(name, target, me, ({ actions }) => actions);
    },
    question: (name: string, target: Target, me: Me) => find(name, target, me, ({ questions }) => questions),
    localInput,
  };
};
export type Finder = ReturnType<typeof createFinder>;
