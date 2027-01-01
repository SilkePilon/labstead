import type { Book } from './book.ts';
import { compare, type Side } from './compare.ts';
import type { Shape } from './kinds.ts';
import { hostname } from './marks.ts';
import { type Entity, type Entry, isAlive, isPresent, isThin, isTouched } from './types.ts';

const MINUTE = 60_000;
const DAY = 86_400_000;
const MOVE_OVERLAP = 10 * MINUTE;
const MOVE_GAP = DAY;

export interface Around {
  book: Book;
  now(): number;
  exists(entry: Entry): boolean;
  answered(entry: Entry): boolean;
  parent(connection: string): string | undefined;
  sees(entry: Entry, kind: string): boolean;
  hint(entry: Entry): Entity | undefined;
}

const sideOf = (entry: Entry): Side => ({
  plugin: entry.plugin,
  name: hostname(entry.name) ?? '',
  marks: entry.marks,
  present: isPresent(entry),
});
const firstOf = (entity: Entity) => Math.min(...entity.entries.map(({ order }) => order));
const byAge = (a: Entity, b: Entity) => a.created - b.created || firstOf(a) - firstOf(b);

export const createMatching = (around: Around) => {
  const { book, now } = around;
  const isVacant = (entry: Entry) => {
    if (entry.layers.length > 0) return entry.missing > 0;
    return !around.exists(entry) || around.answered(entry);
  };
  const judge = (a: Entry, b: Entry) => compare(sideOf(a), sideOf(b), (key) => book.isShared(a.kind, key));

  function fits(entry: Entry, entity: Entity): 'same' | 'different' | 'unknown' {
    const present = entity.entries.some((member) => member !== entry && isPresent(member));
    let same = false;
    for (const member of entity.entries) {
      if (member === entry) continue;
      if (isPresent(member) && member.connection === entry.connection) return 'different';
      const verdict = judge(entry, member);
      if (verdict === 'same') same = true;
      else if (verdict === 'different' && (isPresent(member) || !present)) return 'different';
    }
    return same ? 'same' : 'unknown';
  }

  function matches(entry: Entry): Entity[] {
    const found = new Set<Entity>();
    for (const key of entry.keys)
      for (const other of book.marked(entry.kind, key) ?? [])
        if (other.entity && other.entity !== entry.entity) found.add(other.entity);
    return [...found]
      .filter((entity) => fits(entry, entity) === 'same')
      .sort((a, b) => Number(isAlive(b)) - Number(isAlive(a)) || byAge(a, b));
  }

  function canMerge(a: Entity, b: Entity): boolean {
    const pinned = (entity: Entity) => entity.entries.some((entry) => entry.pinned);
    if (pinned(a) && pinned(b)) return false;
    return a.entries.every((entry) => fits(entry, b) !== 'different');
  }

  function absorb(entity: Entity, others: Entity[]): void {
    let keep = entity;
    for (const other of others) {
      if (other === keep || !canMerge(keep, other)) continue;
      const first = Number(isTouched(other)) - Number(isTouched(keep)) || byAge(keep, other);
      const [winner, loser] = first > 0 ? [other, keep] : [keep, other];
      book.merge(winner, loser);
      keep = winner;
    }
  }

  function heirless(entry: Entry): Entry | undefined {
    const vacant = (other: Entry) =>
      other !== entry && other.connection === entry.connection && other.entity !== undefined && isVacant(other);
    const byMark = entry.keys
      .filter((key) => !book.isShared(entry.kind, key))
      .flatMap((key) => [...(book.marked(entry.kind, key) ?? [])])
      .find((other) => vacant(other) && judge(entry, other) === 'same');
    if (byMark) return byMark;
    return [...(book.named(entry.kind, entry.name) ?? [])]
      .filter((other) => vacant(other) && !isThin(other) && judge(entry, other) !== 'different')
      .sort((a, b) => b.missing - a.missing || b.order - a.order)[0];
  }

  function moved(entry: Entry): Entity | undefined {
    const names = [...(book.named(entry.kind, entry.name) ?? [])].filter(
      (other) =>
        other !== entry &&
        other.entity?.entries.every(isVacant) &&
        other.connection !== entry.connection &&
        judge(entry, other) !== 'different' &&
        (!around.exists(other) || now() - (other.entity.gone || now()) < MOVE_GAP),
    );
    const twin = names.find((other) => other.plugin === entry.plugin && other.id === entry.id);
    if (twin) return twin.entity;
    const entities = new Set(names.map(({ entity }) => entity));
    return entities.size === 1 ? names[0]!.entity : undefined;
  }

  function follow(entry: Entry): boolean {
    const hint = around.hint(entry);
    if (!hint || hint === entry.entity || fits(entry, hint) === 'different') return false;
    const { entity } = entry;
    if (entity?.entries.some((member) => member !== entry && isPresent(member))) return false;
    if (entity) book.merge(hint, entity);
    else book.attach(entry, hint);
    return true;
  }

  return {
    isVacant,
    follow,

    place(entry: Entry, shape: Shape): void {
      if (shape.lasting) {
        const before = heirless(entry);
        if (before) {
          book.inherit(entry, before);
          return;
        }
        const [first, ...rest] = matches(entry);
        if (first) {
          book.attach(entry, first);
          absorb(first, rest);
          return;
        }
        if (follow(entry)) return;
        const old = entry.name === '' ? undefined : moved(entry);
        if (old) {
          book.attach(entry, old);
          return;
        }
      }
      book.create(entry, now());
    },

    lean(entry: Entry): boolean {
      const parent = around.parent(entry.connection);
      const base = parent === undefined ? undefined : book.entry(entry.kind, parent, entry.id)?.entity;
      const direct = around.sees(entry, entry.kind) ? book.entity(entry.kind, entry.id) : undefined;
      const found = base ?? direct ?? matches(entry).find(isAlive);
      if (found) book.attach(entry, found);
      return found !== undefined;
    },

    review(entry: Entry): void {
      const { entity } = entry;
      if (!entity || entry.pinned || follow(entry)) return;
      const others = matches(entry);
      if (entity.entries.length > 1 && entity.entries.some((member) => member !== entry && isPresent(member))) {
        const here = fits(entry, entity);
        if (here !== 'same' && others[0]) {
          book.attach(entry, others[0]);
          return;
        }
        if (here === 'different') {
          const clash = entity.entries.some(
            (member) => member !== entry && !member.pinned && isPresent(member) && judge(entry, member) === 'different',
          );
          if (clash) book.part(entry, now());
          return;
        }
      }
      absorb(entity, others);
    },

    handOver(entry: Entry): void {
      const { entity } = entry;
      if (!entity || entity.entries.some(isPresent)) return;
      const since = now() - MOVE_OVERLAP;
      const fresh = [...(book.named(entry.kind, entry.name) ?? [])].find(
        (other) =>
          other.entity &&
          other.entity !== entity &&
          isPresent(other) &&
          !other.pinned &&
          other.connection !== entry.connection &&
          other.entity.created > Math.max(since, entity.created) &&
          !isTouched(other.entity) &&
          judge(entry, other) !== 'different',
      );
      if (fresh?.entity) book.merge(entity, fresh.entity);
    },
  };
};
export type Matching = ReturnType<typeof createMatching>;
