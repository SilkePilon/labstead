import { isIP } from 'node:net';
import type { FieldInfo, Item, Json, JsonObject, Source } from '@labstead/sdk';
import type { Shape } from './kinds.ts';
import { type Entity, type Entry, isThin, type Layer } from './types.ts';

export type Resolve = (entry: Entry, kind: string, value: string) => string | undefined;
export interface Merging {
  rank(plugin: string, kind: string): number | undefined;
  healthy(connection: string): boolean;
  downSince(connection: string): number | undefined;
  resolve: Resolve;
  refused(connection: string): string[];
  offers(plugin: string, kind: string, name: string): boolean;
}

const isNumber = (name: string) => isIP(name) !== 0 || /^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i.test(name);
const tied = ['since', 'problem'];

const layersOf = (entry: Entry) =>
  entry.layers.length === 1
    ? entry.layers
    : entry.layers.toSorted((a, b) => Number(a.details) - Number(b.details) || b.at - a.at);

export function orderEntries(entity: Entity, { rank, healthy }: Merging): Entry[] {
  const present = entity.entries.filter((entry) => entry.layers.length > 0 && entry.missing === 0);
  const shown = present.some((entry) => !isThin(entry))
    ? present
    : entity.entries.filter(({ layers }) => layers.length > 0);
  if (shown.length < 2) return shown;
  const weigh = (entry: Entry) => rank(entry.plugin, entry.kind) ?? (isThin(entry) ? -1 : 0);
  const fresh = (entry: Entry) => Number(entry.missing === 0 && healthy(entry.connection));
  return shown.sort((a, b) => fresh(b) - fresh(a) || weigh(b) - weigh(a) || a.order - b.order);
}

function translate(
  value: Json,
  field: FieldInfo,
  entry: Entry,
  track: (kind: string, value: string) => string | undefined,
): Json | undefined {
  if (field.type === 'ref') return track(field.kind!, value as string);
  if (field.type === 'refs') {
    const found = (value as string[]).map((one) => track(field.kind!, one)).filter((id) => id !== undefined);
    return [...new Set(found)];
  }
  const parts = Object.entries(field.fields ?? {});
  return (value as JsonObject[]).map((row) => {
    const next = { ...row };
    for (const [name, inner] of parts) {
      const part = row[name];
      if (part === undefined || (inner.type !== 'ref' && inner.type !== 'refs' && inner.type !== 'rows')) continue;
      next[name] = translate(part, inner, entry, track);
    }
    return next;
  });
}

const isInGit = ({ layers }: Entry) => layers.some(({ draft }) => draft.gitops && draft.repo);
export const cannotOf = (entry: Entry, { refused, offers }: Pick<Merging, 'refused' | 'offers'>): string[] => [
  ...entry.layers.flatMap(({ draft }) => (draft.cannot as string[] | undefined) ?? []),
  ...refused(entry.connection).filter(
    (name) => offers(entry.plugin, entry.kind, name) && !(name === 'setup' && isInGit(entry)),
  ),
];

function impossible(entries: Entry[], around: Merging): string[] {
  const sides = entries.map((entry) => ({ entry, cannot: cannotOf(entry, around) }));
  const names = new Set(sides.flatMap(({ cannot }) => cannot));
  return [...names].filter(
    (name) =>
      !sides.some(({ entry, cannot }) => !cannot.includes(name) && around.offers(entry.plugin, entry.kind, name)),
  );
}

export const WEBSITE = 'website-icon';
function faceOf({ own, dress, bare }: Entity): { name: string; logo?: string } {
  const logo = dress.logo && dress.over === bare.logo ? dress.logo : bare.logo;
  return {
    name: own.name ?? (dress.name && dress.from === bare.name ? dress.name : bare.name),
    logo: own.logo === WEBSITE ? (dress.page ?? logo) : (own.logo ?? logo),
  };
}

export function mergeItem(entity: Entity, shape: Shape, around: Merging): Item | undefined {
  const entries = orderEntries(entity, around);
  const lead = entries.find((entry) => !isThin(entry));
  if (!lead) return undefined;
  const sources = entries.flatMap((entry) => layersOf(entry).map((layer) => ({ entry, layer })));
  entity.winners.clear();
  entity.uses.clear();
  entity.open = false;
  const track = (entry: Entry) => (kind: string, value: string) => {
    const id = around.resolve(entry, kind, value);
    if (id === undefined) entity.open = true;
    else entity.uses.add(`${kind}/${id}`);
    return id;
  };
  const won = new Map<string, { entry: Entry; layer: Layer }>();
  const win = (name: string) => {
    const found = sources.find(({ layer }) => layer.draft[name] !== undefined);
    if (found) won.set(name, found);
    return found;
  };
  for (const [name] of shape.fields) win(name);
  for (const [name, { wins, choices }] of shape.fields) {
    if (!wins || !choices || sources.length < 2) continue;
    const order = Object.keys(choices);
    const place = ({ layer }: { layer: Layer }) => order.indexOf(String(layer.draft[name]));
    const known = sources.filter(({ layer }) => layer.draft[name] !== undefined).sort((a, b) => place(a) - place(b));
    const best = wins === 'first' ? known[0] : known.at(-1);
    if (best) won.set(name, best);
  }
  for (const [name, { of }] of shape.fields) {
    const winner = of === undefined ? undefined : won.get(name);
    if (winner && winner.layer.draft[of!] !== undefined) won.set(of!, winner);
  }
  const stateful = shape.kind.state ? won.get(shape.kind.state)?.entry : undefined;
  if (stateful && entries.length > 1)
    for (const name of tied) if (won.has(name) && won.get(name)!.entry !== stateful) won.delete(name);

  const refs = new Map(shape.refs);
  const named = entries.find(({ name }) => name !== '' && !isNumber(name)) ?? entries.find(({ name }) => name) ?? lead;
  const given = (name: string) =>
    sources.find(({ layer }) => layer.draft[name] !== undefined)?.layer.draft[name] as string | undefined;
  const link = given('link');
  const drawn = given('logo');
  entity.bare = { name: named.name || entity.id, ...(drawn === undefined ? {} : { logo: drawn }) };
  const face = faceOf(entity);
  const item: JsonObject = { id: entity.id, kind: entity.kind, name: face.name };
  if (link !== undefined) item.link = link;
  if (face.logo !== undefined) item.logo = face.logo;
  for (const kind of ['app', 'machine'] as const) {
    if (entity.kind === kind) continue;
    for (const { entry, layer } of sources) {
      const value = layer.draft[kind];
      const id = typeof value === 'string' ? track(entry)(kind, value) : undefined;
      if (id === undefined) continue;
      item[kind] = id;
      break;
    }
  }
  for (const [name] of shape.fields) {
    const winner = won.get(name);
    if (!winner) continue;
    const value = winner.layer.draft[name]!;
    const field = refs.get(name);
    const shown = field ? translate(value, field, winner.entry, track(winner.entry)) : value;
    if (shown !== undefined) item[name] = shown;
  }
  for (const name of shape.history) {
    const winner = won.get(name);
    if (winner) entity.winners.set(name, winner.layer);
  }
  const cannot = impossible(entries, around);
  if (cannot.length > 0) item.cannot = cannot;
  item.from = entries.map(({ plugin, connection, id }): Source => ({ plugin, connection, id })) as unknown as Json;
  const down = entries.map(({ connection }) => around.downSince(connection));
  if (down.every((since) => since !== undefined)) item.lost = Math.max(...(down as number[]));
  item.seen = Math.max(...lead.layers.map(({ at }) => at));
  return item as unknown as Item;
}
