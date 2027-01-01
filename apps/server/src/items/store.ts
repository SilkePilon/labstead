import type { Connection } from '@labstead/protocol';
import type { FieldInfo, Item, Json, JsonObject, Kind, Source } from '@labstead/sdk';
import type { Core, Drafted, Items, Sample } from '../core.ts';
import { Problem } from '../problem.ts';
import { isInner, isLoop, parsePlace } from './address.ts';
import { Book } from './book.ts';
import { isSame } from './clean.ts';
import { createShapes, type Shape } from './kinds.ts';
import { buildLinks, type Links, type Near, signatureOf } from './links.ts';
import { createLists } from './lists.ts';
import { hostname } from './marks.ts';
import { createMatching } from './matching.ts';
import { cannotOf, type Merging, mergeItem } from './merge.ts';
import { createRows, migrations } from './rows.ts';
import { type Entity, type Entry, isAlive, isPresent, isTouched } from './types.ts';

const DAY = 86_400_000;
const KEEP_DAYS = 90;
const MOST_GONE = 2000;
const MOST_ROUNDS = 6;
const linked = new Set(['app', 'part', 'machine', 'route']);
const settled = new Set(['app', 'part', 'machine', 'platform']);

export interface Outbox {
  items(kind: string, set: Item[], gone: string[]): void;
  samples(time: number, list: Sample[]): void;
}
export interface StoreOptions {
  now?: () => number;
  grace?: number;
}

const letters = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

export const createStore = (core: Core, outbox: Outbox, { now = Date.now, grace = 10_000 }: StoreOptions = {}) => {
  core.db.migrate(migrations);
  const shapes = createShapes();
  const rows = createRows(core.db);
  const dirty = new Set<Entity>();
  const down = new Map<string, number>();
  const sampled = new Set<Entity>();
  const removed = new Set<string>();
  const lists = new Map<string, Item[]>();
  const out = new Map<string, { set: Map<string, Item>; gone: Set<string> }>();
  let links: Links | undefined;
  let linksChanged = true;
  let born = false;
  let samples: Sample[] = [];

  const book = new Book(rows, (entity) => dirty.add(entity));
  const connectionOf = (id: string) => core.plugins.connection(id);
  const parentOf = (id: string) => connectionOf(id)?.of;
  const shapeOf = (kind: string) => shapes.get(kind);
  const kindId = (kind: Kind | string) => (typeof kind === 'string' ? kind : kind.id);

  const seenBy = ({ plugin }: Entry, kind: string) => {
    const entry = core.plugins.loaded(plugin)?.entry;
    return entry === undefined || entry.sees.includes(kind) || entry.details.includes(kind);
  };

  const sources = createLists(
    {
      book,
      shapes,
      now,
      grace,
      changes: { dirty: (entity) => dirty.add(entity), sampled: (entity) => sampled.add(entity) },
    },
    () => matching,
  );
  const matching = createMatching({
    ...{ book, now, parent: parentOf, answered: sources.answered },
    sees: seenBy,
    hint({ kind, connection: id, plugin, name }) {
      const app = kind === 'app' ? connectionOf(id)?.app : undefined;
      const own = core.plugins.loaded(plugin)?.entry.name;
      return app && own && letters(name) === letters(own) ? book.entity(kind, app) : undefined;
    },
    exists: ({ connection: id, plugin }) => {
      const connection = connectionOf(id);
      if (connection === undefined) return plugin === id && core.plugins.loaded(plugin) === undefined;
      return connection.state !== 'off';
    },
  });

  function byIdentity(kind: string, value: string): string | undefined {
    const shape = shapeOf(kind);
    if (!shape) return undefined;
    const plain = value.toLowerCase();
    const found = new Set<Entity>();
    for (const field of [...shape.sure, ...shape.likely])
      for (const key of new Set([plain, plain.replace(/[\s:._-]/g, ''), hostname(value) ?? plain]))
        for (const entry of book.marked(kind, `${field}=${key}`) ?? [])
          if (entry.entity && isPresent(entry)) found.add(entry.entity);
    return found.size === 1 ? [...found][0]!.id : undefined;
  }

  const nearOf = (entry: Entry): Near => {
    const connection = connectionOf(entry.connection);
    const parent = connection?.of;
    return {
      app: connection?.app,
      machine: connection?.machine,
      connections: parent === undefined ? [entry.connection] : [entry.connection, parent],
    };
  };

  const merging: Merging = {
    rank(plugin, kind) {
      const { rank, provides } = core.plugins.loaded(plugin)?.plugin ?? {};
      for (const [name, value] of Object.entries(rank ?? {})) if ((provides?.[name]?.id ?? name) === kind) return value;
      return undefined;
    },
    refused: (id) => connectionOf(id)?.cannot ?? [],
    offers(plugin, kind, name) {
      const entry = core.plugins.loaded(plugin)?.entry;
      if (!entry) return false;
      const on = (entry.abilities as Record<string, string[]>)[name];
      return on?.includes(kind) || entry.actions.some((action) => action.id === name && action.on === kind);
    },
    healthy: (id) => !down.has(id),
    downSince: (id) => down.get(id),
    resolve(entry, kind, value) {
      const parent = parentOf(entry.connection);
      const local =
        book.entry(kind, entry.connection, value)?.entity ??
        (parent === undefined ? undefined : book.entry(kind, parent, value)?.entity);
      if (local) return local.id;
      const known = seenBy(entry, kind) ? book.entity(kind, value) : undefined;
      if (known) return known.id;
      return byIdentity(kind, value) ?? (kind === 'app' ? links?.app(value, nearOf(entry))?.app : undefined);
    },
  };

  const itemsOf = (kind: string): Item[] => {
    const known = lists.get(kind);
    if (known) return known;
    const list = [...book.entities(kind)].map(({ item }) => item).filter((item) => item !== undefined);
    lists.set(kind, list);
    return list;
  };
  const boxOf = (kind: string) => {
    let box = out.get(kind);
    if (!box) out.set(kind, (box = { set: new Map(), gone: new Set() }));
    return box;
  };

  function locate(entity: Entity, item: Item, shape: Shape): void {
    entity.placed = false;
    if (settled.has(entity.kind)) return;
    const record = item as unknown as JsonObject;
    const connections = entity.entries
      .filter((entry) => entry.layers.length > 0)
      .map((entry) => connectionOf(entry.connection));
    item.machine ??= connections.find((connection) => connection?.machine)?.machine;
    if (item.machine === undefined) delete item.machine;
    if (item.app !== undefined) return;
    const near = nearOf(entity.entries.find((entry) => entry.layers.length > 0)!);
    if (item.machine) near.machine = item.machine;
    if (entity.kind === 'route') near.byRoute = false;
    const points = shape.places.flatMap((name) => (record[name] as string | string[] | undefined) ?? []);
    for (const value of item.link ? [...points, item.link] : points) {
      entity.placed = true;
      const hit = links?.app(value, near);
      if (!hit || (item.app !== undefined && !hit.exact)) continue;
      item.app = hit.app;
      if (hit.exact) break;
    }
    if (points.length === 0) item.app ??= connections.find((connection) => connection?.app)?.app;
    if (item.app === undefined) delete item.app;
    else entity.uses.add(`app/${item.app}`);
  }

  function vanish(entity: Entity): void {
    entity.item = undefined;
    entity.placed = false;
    removed.add(`${entity.kind}/${entity.id}`);
    lists.delete(entity.kind);
    if (linked.has(entity.kind)) linksChanged = true;
    const box = boxOf(entity.kind);
    if (book.entity(entity.kind, entity.id) !== entity || !entity.item) {
      box.set.delete(entity.id);
      box.gone.add(entity.id);
    }
  }

  function rebuild(entity: Entity): void {
    const shape = shapeOf(entity.kind);
    const before = entity.item;
    const listed = book.entity(entity.kind, entity.id) === entity;
    const item = listed && shape && isAlive(entity) ? mergeItem(entity, shape, merging) : undefined;
    if (!item) {
      if (before) vanish(entity);
      if (listed && shape && (shape.brief || !shape.lasting) && !isTouched(entity)) book.remove(entity);
      return;
    }
    locate(entity, item, shape!);
    sampled.add(entity);
    if (linked.has(entity.kind)) {
      const signature = signatureOf(item);
      if (signature !== entity.signature) linksChanged = true;
      entity.signature = signature;
    }
    if (before && isSame({ ...before, seen: 0 } as unknown as Json, { ...item, seen: 0 } as unknown as Json)) {
      before.seen = item.seen;
      return;
    }
    if (!before) born = true;
    entity.item = item;
    lists.delete(entity.kind);
    const box = boxOf(entity.kind);
    box.gone.delete(entity.id);
    box.set.set(entity.id, item);
  }

  const shown = function* () {
    for (const kind of book.kinds()) for (const entity of book.entities(kind)) if (entity.item) yield entity;
  };

  function settle(): void {
    for (let round = 0; round < MOST_ROUNDS && (dirty.size > 0 || linksChanged); round++) {
      const batch = [...dirty];
      dirty.clear();
      for (const entity of batch) rebuild(entity);
      const follows = (entity: Entity) => (born && entity.open) || [...entity.uses].some((id) => removed.has(id));
      if (born || removed.size > 0) for (const entity of shown()) if (follows(entity)) dirty.add(entity);
      born = false;
      removed.clear();
      if (!linksChanged) continue;
      linksChanged = false;
      links = buildLinks(itemsOf('app'), itemsOf('part'), itemsOf('machine'), itemsOf('route'));
      for (const entity of shown())
        if (entity.placed || entity.open || (entity.item!.app === undefined && !settled.has(entity.kind)))
          dirty.add(entity);
    }
    collectSamples();
  }

  function collectSamples(): void {
    for (const entity of sampled) {
      if (!entity.item) continue;
      const seen = Math.max(...entity.entries.flatMap(({ layers }) => layers.map(({ at }) => at)));
      if (seen > entity.item.seen) entity.item.seen = seen;
      for (const [field, layer] of entity.winners) {
        if (!layer.fresh) continue;
        const value = (entity.item as unknown as JsonObject)[field];
        if (typeof value === 'number') samples.push({ kind: entity.kind, id: entity.id, field, value });
      }
    }
    for (const entity of sampled)
      for (const entry of entity.entries) for (const layer of entry.layers) layer.fresh = false;
    sampled.clear();
  }

  function prune(): void {
    const old = now() - KEEP_DAYS * DAY;
    for (const kind of [...book.kinds()]) {
      const resting = [...book.entities(kind)].filter(
        (entity) => !entity.item && !isTouched(entity) && entity.entries.every(matching.isVacant),
      );
      for (const entity of resting) {
        if (entity.gone > 0) continue;
        entity.gone = now();
        book.save(entity);
      }
      resting.sort((a, b) => b.gone - a.gone);
      const keeps = (entity: Entity, index: number) =>
        index < MOST_GONE && (entity.gone > old || shapeOf(kind)?.kind.same !== undefined);
      resting.forEach((entity, index) => {
        if (!keeps(entity, index)) book.remove(entity);
      });
    }
  }

  const need = (kind: string, id: string): Entity => {
    const entity = book.entity(kind, id);
    if (!entity) throw new Problem(404, 'missing', 'This item no longer exists');
    return entity;
  };

  function unview(field: FieldInfo, value: Json, connection: string): Json {
    const local = (id: string) =>
      book.entity(field.kind!, id)?.entries.find((entry) => entry.connection === connection)?.id ?? id;
    if (field.type === 'ref') return local(value as string);
    return field.type === 'refs' ? (value as string[]).map(local) : value;
  }

  const items: Items = {
    kinds: () => shapes.all().map(({ kind }) => kind),
    kind: (id) => shapeOf(id)?.kind,
    learn(kinds, owner) {
      const learned = shapes.learn(kinds, owner);
      for (const { kind } of learned) for (const entity of book.entities(kind.id)) dirty.add(entity);
    },
    all(kind) {
      settle();
      return itemsOf(kindId(kind)) as never;
    },
    one(kind, id) {
      settle();
      return book.entity(kindId(kind), id)?.item as never;
    },
    apply: (drafted: Drafted) => ({ faults: sources.apply(drafted) }),
    drop: (connection, collector) => sources.drop(connection, collector),
    find(kind, { source, host, address }) {
      settle();
      if (source) {
        const found = book.entry(kind, source.connection, source.id)?.entity?.item;
        if (found) return found;
      }
      const text = address ?? host;
      if (text === undefined) return undefined;
      const place = parsePlace(text);
      const id =
        kind === 'app'
          ? links?.app(text, { connections: [] })?.app
          : place && !isLoop(place.host) && !(isInner(place.host) && place.host.includes('.'))
            ? ((kind === 'machine' ? links?.machine(place.host) : undefined) ?? byIdentity(kind, place.host))
            : undefined;
      return id === undefined ? undefined : book.entity(kind, id)?.item;
    },
    rename(kind, id, { name, logo, hidden }) {
      const entity = need(kind, id);
      if (name !== undefined) entity.own.name = name?.trim() || undefined;
      if (logo !== undefined) entity.own.logo = logo || undefined;
      if (hidden !== undefined) entity.own.hidden = hidden || undefined;
      book.save(entity);
      dirty.add(entity);
    },
    bare(kind, id) {
      settle();
      const entity = book.entity(kind, id);
      return entity?.item && { ...entity.bare, ...(entity.own.logo ? { chosen: entity.own.logo } : {}) };
    },
    dress(kind, id, dress) {
      const entity = book.entity(kind, id);
      if (!entity || isSame(entity.dress as Json, dress as Json)) return;
      entity.dress = dress;
      dirty.add(entity);
    },
    join(kind, ids) {
      const [first, ...others] = [...new Set(ids.map((id) => need(kind, id)))];
      if (!first || others.length === 0) throw new Problem(400, 'input', 'Select two different items');
      for (const other of others) book.merge(first, other);
      for (const entry of first.entries) book.pin(entry, true);
    },
    split(kind, id) {
      const entity = need(kind, id);
      const parts = entity.entries.filter((entry) => entry.layers.length > 0);
      if (parts.length < 2) throw new Problem(409, 'single', 'This item has one source');
      const stays = parts.find(({ home }) => home === entity.id) ?? parts[0]!;
      for (const entry of parts) {
        book.pin(entry, true);
        if (entry !== stays) book.part(entry, now());
      }
    },
    answered: sources.hasAnswer,
    view(kind, id, connection) {
      settle();
      const entity = book.entity(kind, id);
      const shape = shapeOf(kind);
      if (!entity?.item || !shape) return undefined;
      const parent = parentOf(connection);
      const own =
        entity.entries.find((entry) => entry.connection === connection) ??
        entity.entries.find((entry) => entry.connection === parent);
      const from = own?.connection ?? connection;
      const seen = { ...entity.item } as unknown as JsonObject;
      if (own) seen.id = own.id;
      const cannot = own ? cannotOf(own, merging) : [];
      if (cannot.length > 0) seen.cannot = cannot;
      else delete seen.cannot;
      for (const [name, field] of [...shape.refs, ...baseRefs]) {
        const value = seen[name];
        if (value !== undefined) seen[name] = unview(field, value, from);
      }
      return seen as unknown as Item;
    },
    flush() {
      settle();
      for (const [kind, { set, gone }] of out)
        if (set.size > 0 || gone.size > 0) outbox.items(kind, [...set.values()], [...gone]);
      out.clear();
      if (samples.length > 0) {
        const list = samples;
        samples = [];
        outbox.samples(now(), list);
      }
      rows.write();
    },
  };

  return {
    items,
    load: () => book.load(),
    own: () =>
      [...book.kinds()].flatMap((kind) =>
        [...book.entities(kind)]
          .filter(({ own }) => Object.values(own).some((value) => value !== undefined))
          .map(({ id, own }) => ({ id: `${kind}/${id}`, ...own })),
      ),
    ownOf: (kind: string, id: string) => {
      const entity = need(kind, id);
      return { id: `${kind}/${entity.id}`, ...entity.own };
    },
    hear({ id, state }: Pick<Connection, 'id' | 'state'>, gone: boolean) {
      if (gone || state === 'off' || state === 'connected') down.delete(id);
      else if (state !== 'connecting' && !down.has(id)) down.set(id, now());
      for (const entry of book.of(id)) {
        if (entry.kind === 'app' && !gone) matching.follow(entry);
        if (entry.entity?.item) dirty.add(entry.entity);
      }
    },
    knows: (kind: string, id: string) => book.entity(kind, id) !== undefined,
    sweep: () => sources.sweep(),
    prune,
    sources: (kind: string, id: string): Source[] => items.one(kind, id)?.from ?? [],
  };
};
const baseRefs: [string, FieldInfo][] = [
  ['app', { type: 'ref', kind: 'app' }],
  ['machine', { type: 'ref', kind: 'machine' }],
];
export type Store = ReturnType<typeof createStore>;
