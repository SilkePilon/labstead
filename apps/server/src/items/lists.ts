import type { Json } from '@labstead/sdk';
import type { Drafted } from '../core.ts';
import type { Book } from './book.ts';
import { cleanItem, isSame } from './clean.ts';
import type { Shape, Shapes } from './kinds.ts';
import { marksOf } from './marks.ts';
import type { Matching } from './matching.ts';
import { type Entity, type Entry, entryKey, isAlive, isThin } from './types.ts';

const MOST_FAULTS = 20;

export interface Changes {
  dirty(entity: Entity): void;
  sampled(entity: Entity): void;
}
interface Waiting {
  entry: Entry;
  since: number;
}

export const createLists = (
  { book, shapes, changes, now, grace }: { book: Book; shapes: Shapes; changes: Changes; now(): number; grace: number },
  matching: () => Matching,
) => {
  const given = new Map<string, Set<string>>();
  const answers = new Set<string>();
  const missing = new Map<string, Waiting>();
  const loose = new Map<string, Entry>();
  const listKey = (connection: string, collector: string, kind: string) => `${connection}\0${collector}\0${kind}`;

  function retire(entry: Entry): void {
    missing.delete(entryKey(entry.kind, entry.connection, entry.id));
    loose.delete(entryKey(entry.kind, entry.connection, entry.id));
    entry.layers = [];
    entry.missing = 0;
    const { entity } = entry;
    if (!entity) {
      book.forget(entry);
      return;
    }
    changes.dirty(entity);
    if (entity.gone === 0 && !isAlive(entity)) {
      entity.gone = now();
      book.save(entity);
    }
  }

  function write(
    entry: Entry,
    drafted: Drafted,
    shape: Shape,
    draft: NonNullable<ReturnType<typeof cleanItem>>,
  ): boolean {
    const { collector, details } = drafted;
    const at = now();
    if (entry.missing > 0 && !details) {
      entry.layers = entry.layers.filter((layer) => layer.details);
      entry.missing = 0;
      missing.delete(entryKey(entry.kind, entry.connection, entry.id));
    }
    const layer = entry.layers.find((one) => one.collector === collector);
    const same = layer !== undefined && isSame(layer.draft, draft);
    if (layer) Object.assign(layer, { at, fresh: true, draft: same ? layer.draft : draft });
    else entry.layers.push({ collector, details, at, fresh: true, draft });
    if (!details) entry.collector = collector;
    if (same && entry.entity?.item) {
      changes.sampled(entry.entity);
      return false;
    }
    const newest = entry.layers.toSorted((a, b) => Number(a.details) - Number(b.details) || b.at - a.at);
    const whole = newest.length === 1 ? draft : Object.assign({}, ...newest.toReversed().map((one) => one.draft));
    const remarked = book.describe(
      entry,
      newest.find((one) => one.draft.name !== '')?.draft.name ?? '',
      marksOf(whole, shape),
    );
    if (entry.entity) changes.dirty(entry.entity);
    return remarked;
  }

  function leave(entry: Entry, drafted: Drafted, atOnce: boolean): void {
    const own = entry.layers.find((layer) => layer.collector === drafted.collector);
    if (!own) return;
    if (drafted.details) {
      entry.layers = entry.layers.filter((layer) => layer !== own);
      if (entry.entity) changes.dirty(entry.entity);
      if (entry.layers.length === 0) retire(entry);
      return;
    }
    if (entry.missing > 0) return;
    entry.missing = now();
    if (atOnce) {
      retire(entry);
      return;
    }
    missing.set(entryKey(entry.kind, entry.connection, entry.id), { entry, since: entry.missing });
    if (entry.entity) changes.dirty(entry.entity);
  }

  function take(drafted: Drafted, shape: Shape, raws: Json[], report: (where: string, what: string) => void): void {
    const { plugin, connection, collector, details } = drafted;
    const kind = shape.kind.id;
    const key = listKey(connection, collector, kind);
    const before = given.get(key);
    const ids = new Set<string>();
    const fresh: Entry[] = [];
    const remarked: Entry[] = [];
    for (const raw of raws) {
      const draft = cleanItem(raw, shape, details, report);
      if (!draft) continue;
      if (ids.has(draft.id)) {
        report(`${kind}.id`, `${draft.id} is used twice`);
        continue;
      }
      ids.add(draft.id);
      const entry =
        book.entry(kind, connection, draft.id) ?? book.add({ kind, plugin, connection, id: draft.id, collector });
      const changed = write(entry, drafted, shape, draft);
      if (!entry.entity) fresh.push(entry);
      else if (changed) remarked.push(entry);
      if (entry.entity?.gone && !isThin(entry)) {
        entry.entity.gone = 0;
        book.save(entry.entity);
      }
    }
    given.set(key, ids);
    if (!details) answers.add(key);
    const atOnce = drafted.final === true || shape.brief || !shape.lasting || grace === 0;
    const left: Entry[] = [];
    for (const id of before ?? []) {
      const entry = ids.has(id) ? undefined : book.entry(kind, connection, id);
      if (!entry) continue;
      leave(entry, drafted, atOnce && fresh.length === 0);
      left.push(entry);
    }
    for (const entry of fresh) {
      if (isThin(entry)) loose.set(entryKey(kind, connection, entry.id), entry);
      else matching().place(entry, shape);
      if (entry.entity?.gone) {
        entry.entity.gone = 0;
        book.save(entry.entity);
      }
    }
    if (shape.lasting) {
      for (const entry of remarked) if (!isThin(entry)) matching().review(entry);
      for (const entry of left) if (entry.entity) matching().handOver(entry);
    }
    if (atOnce && fresh.length > 0) for (const entry of left) if (entry.missing > 0) retire(entry);
    for (const [name, entry] of loose) {
      if (!isThin(entry)) {
        loose.delete(name);
        if (!entry.entity) matching().place(entry, shapes.get(entry.kind)!);
      } else if (matching().lean(entry)) loose.delete(name);
    }
  }

  return {
    answered: (entry: Entry) => answers.has(listKey(entry.connection, entry.collector, entry.kind)),
    hasAnswer: (connection: string, kind: string) =>
      [...answers].some((key) => key.startsWith(`${connection}\0`) && key.endsWith(`\0${kind}`)),

    apply(drafted: Drafted): string[] {
      const faults = new Set<string>();
      const report = (where: string, what: string) => {
        if (faults.size < MOST_FAULTS) faults.add(`${where} ${what}`);
      };
      for (const [kind, raws] of Object.entries(drafted.items)) {
        const shape = shapes.get(kind);
        if (shape) take(drafted, shape, raws, report);
        else report(kind, 'is not a known kind');
      }
      return [...faults];
    },

    drop(connection: string, collector?: string): void {
      for (const entry of [...book.of(connection)]) {
        if (collector !== undefined) entry.layers = entry.layers.filter((layer) => layer.collector !== collector);
        if (entry.entity) changes.dirty(entry.entity);
        if (collector === undefined || (entry.layers.length === 0 && entry.collector === collector)) retire(entry);
      }
      const from = `${connection}\0${collector === undefined ? '' : `${collector}\0`}`;
      for (const key of given.keys()) if (key.startsWith(from)) given.delete(key);
      for (const key of answers) if (key.startsWith(from)) answers.delete(key);
    },

    sweep(): void {
      const due = now() - grace;
      for (const { entry, since } of missing.values()) if (since <= due) retire(entry);
    },
  };
};
export type Lists = ReturnType<typeof createLists>;
