import { type Mark, markKeys } from './marks.ts';
import type { Rows } from './rows.ts';
import { createNumbers, slugOf } from './slug.ts';
import { type Entity, type Entry, entryKey, isPresent, type OwnNames } from './types.ts';

const nested = <V>(map: Map<string, Map<string, V>>, key: string) => {
  let inner = map.get(key);
  if (!inner) map.set(key, (inner = new Map()));
  return inner;
};
const collect = (map: Map<string, Set<Entry>>, key: string, entry: Entry) => {
  const set = map.get(key);
  if (set) set.add(entry);
  else map.set(key, new Set([entry]));
};
const release = (map: Map<string, Set<Entry>>, key: string, entry: Entry) => {
  const set = map.get(key);
  if (set?.delete(entry) && set.size === 0) map.delete(key);
};

export class Book {
  readonly entries = new Map<string, Entry>();
  #rows: Rows;
  #entities = new Map<string, Map<string, Entity>>();
  #aliases = new Map<string, Map<string, string>>();
  #marks = new Map<string, Map<string, Set<Entry>>>();
  #names = new Map<string, Map<string, Set<Entry>>>();
  #connections = new Map<string, Set<Entry>>();
  #order = 0;
  #number = createNumbers();
  #changed: (entity: Entity) => void;

  constructor(rows: Rows, changed: (entity: Entity) => void) {
    this.#rows = rows;
    this.#changed = changed;
  }

  load(): void {
    const saved = this.#rows.read();
    for (const { kind, id, created, gone, name, logo, hidden } of saved.entities) {
      const own: OwnNames = {};
      if (name !== null) own.name = name;
      if (logo !== null) own.logo = logo;
      if (hidden) own.hidden = true;
      nested(this.#entities, kind).set(id, blank(kind, id, created, gone, own));
    }
    for (const { kind, id, leads } of saved.aliases) nested(this.#aliases, kind).set(id, leads);
    for (const row of saved.sources) {
      const entity = this.entity(row.kind, row.entity);
      if (!entity) continue;
      const { kind, plugin, connection, name, collector, home } = row;
      const entry = this.#index({
        ...{ kind, plugin, connection, name, collector, home, id: row.source, entity },
        ...{ layers: [], missing: 0, marks: [], keys: [], order: ++this.#order, pinned: row.pinned === 1 },
      });
      this.#mark(entry, JSON.parse(row.marks) as Mark[]);
      entity.entries.push(entry);
    }
  }

  entry(kind: string, connection: string, id: string): Entry | undefined {
    return this.entries.get(entryKey(kind, connection, id));
  }

  entity(kind: string, id: string): Entity | undefined {
    const inner = this.#entities.get(kind);
    const leads = this.#aliases.get(kind)?.get(id);
    return inner?.get(id) ?? (leads === undefined ? undefined : inner?.get(leads));
  }

  entities(kind: string): Iterable<Entity> {
    return this.#entities.get(kind)?.values() ?? [];
  }

  kinds(): Iterable<string> {
    return this.#entities.keys();
  }

  of(connection: string): Iterable<Entry> {
    return this.#connections.get(connection) ?? [];
  }

  marked(kind: string, key: string): ReadonlySet<Entry> | undefined {
    return this.#marks.get(kind)?.get(key);
  }

  named(kind: string, name: string): ReadonlySet<Entry> | undefined {
    return this.#names.get(kind)?.get(name.toLowerCase());
  }

  isShared(kind: string, key: string): boolean {
    const holders = this.marked(kind, key);
    if (!holders || holders.size < 2) return false;
    const seen = new Set<string>();
    for (const entry of holders) {
      if (!isPresent(entry)) continue;
      if (seen.has(entry.connection)) return true;
      seen.add(entry.connection);
    }
    return false;
  }

  add(source: { kind: string; plugin: string; connection: string; id: string; collector: string }): Entry {
    return this.#index({
      ...source,
      ...{ name: '', layers: [], missing: 0, marks: [], keys: [], order: ++this.#order },
      ...{ pinned: false, home: '', entity: undefined },
    });
  }

  describe(entry: Entry, name: string, marks: Mark[]): boolean {
    const renamed = name !== entry.name;
    if (renamed) {
      const names = nested(this.#names, entry.kind);
      release(names, entry.name.toLowerCase(), entry);
      entry.name = name;
      collect(names, name.toLowerCase(), entry);
    }
    const before = entry.keys.join('\0');
    this.#mark(entry, marks);
    const remarked = before !== entry.keys.join('\0');
    if ((renamed || remarked) && entry.entity) this.#rows.saveSource(entry);
    return remarked;
  }

  attach(entry: Entry, entity: Entity): void {
    const before = entry.entity;
    if (before === entity) return;
    if (before) {
      before.entries = before.entries.filter((other) => other !== entry);
      this.#changed(before);
    }
    entry.entity = entity;
    if (!entry.home) entry.home = entity.id;
    entity.entries.push(entry);
    this.#rows.saveSource(entry);
    this.#changed(entity);
  }

  create(entry: Entry, now: number, wanted = slugOf(entry.name, entry.id)): Entity {
    const { kind } = entry;
    const taken = (id: string) => this.#entities.get(kind)?.has(id) || this.#aliases.get(kind)?.has(id) || false;
    const entity = blank(kind, this.#number(kind, wanted, taken), now, 0, {});
    nested(this.#entities, kind).set(entity.id, entity);
    this.#rows.saveEntity(entity);
    this.attach(entry, entity);
    return entity;
  }

  merge(keep: Entity, other: Entity): void {
    for (const entry of [...other.entries]) this.attach(entry, keep);
    keep.own = { ...other.own, ...keep.own };
    this.#entities.get(keep.kind)!.delete(other.id);
    this.#rows.dropEntity(keep.kind, other.id);
    const aliases = nested(this.#aliases, keep.kind);
    for (const [id, leads] of aliases) if (leads === other.id) this.#lead(keep.kind, id, keep.id);
    this.#lead(keep.kind, other.id, keep.id);
    this.#rows.saveEntity(keep);
  }

  part(entry: Entry, now: number): Entity {
    const { kind, home } = entry;
    const aliases = this.#aliases.get(kind);
    const free = home !== '' && home !== entry.entity?.id && aliases?.has(home);
    if (free) {
      aliases!.delete(home);
      this.#rows.dropAlias(kind, home);
    }
    const entity = this.create(entry, now, free ? home : undefined);
    entry.home = entity.id;
    this.#rows.saveSource(entry);
    return entity;
  }

  pin(entry: Entry, pinned: boolean): void {
    if (entry.pinned === pinned) return;
    entry.pinned = pinned;
    this.#rows.saveSource(entry);
  }

  inherit(entry: Entry, from: Entry): void {
    const entity = from.entity!;
    entry.pinned = from.pinned;
    entry.home = from.home;
    this.forget(from);
    this.attach(entry, entity);
  }

  forget(entry: Entry): void {
    const { kind, connection, id, name, entity } = entry;
    this.entries.delete(entryKey(kind, connection, id));
    release(nested(this.#names, kind), name.toLowerCase(), entry);
    this.#mark(entry, []);
    release(this.#connections, connection, entry);
    if (entity) {
      entity.entries = entity.entries.filter((other) => other !== entry);
      entry.entity = undefined;
      this.#changed(entity);
    }
    this.#rows.dropSource(entry);
  }

  remove(entity: Entity): void {
    for (const entry of [...entity.entries]) this.forget(entry);
    this.#entities.get(entity.kind)?.delete(entity.id);
    this.#rows.dropEntity(entity.kind, entity.id);
    const aliases = this.#aliases.get(entity.kind);
    for (const [id, leads] of aliases ?? []) {
      if (leads !== entity.id) continue;
      aliases!.delete(id);
      this.#rows.dropAlias(entity.kind, id);
    }
  }

  save(entity: Entity): void {
    this.#rows.saveEntity(entity);
  }

  #lead(kind: string, id: string, leads: string) {
    nested(this.#aliases, kind).set(id, leads);
    this.#rows.saveAlias(kind, id, leads);
  }

  #index(entry: Entry): Entry {
    this.entries.set(entryKey(entry.kind, entry.connection, entry.id), entry);
    collect(nested(this.#names, entry.kind), entry.name.toLowerCase(), entry);
    collect(this.#connections, entry.connection, entry);
    return entry;
  }

  #mark(entry: Entry, marks: Mark[]) {
    const index = nested(this.#marks, entry.kind);
    for (const key of entry.keys) release(index, key, entry);
    entry.marks = marks;
    entry.keys = markKeys(marks);
    for (const key of entry.keys) collect(index, key, entry);
  }
}

const blank = (kind: string, id: string, created: number, gone: number, own: OwnNames): Entity => ({
  ...{ kind, id, created, gone, own, entries: [], item: undefined, winners: new Map(), uses: new Set() },
  ...{ open: false, placed: false, signature: '', dress: {}, bare: { name: id } },
});
