import type { Issue } from '@labstead/protocol';
import { type Item, stillSeen } from '@labstead/sdk';
import type { Core } from '../core.ts';
import { type Draft, keyOf } from './book.ts';
import { createCauses } from './causes.ts';
import { createMeasures } from './measures.ts';
import { createRules, judge, type Rule } from './rules.ts';
import { durationText, fill, many, valueText } from './text.ts';
import { lengthOf, MINUTE, SECOND } from './time.ts';

const CALM = 30 * SECOND;
const LONGEST_CALM = 5 * MINUTE;
const GONE = 2 * MINUTE;
const START_GRACE = 5 * MINUTE;
const LEAST_SEEN = 20 * SECOND;
const BRIEF = 45 * SECOND;

interface Entry {
  rule: Rule;
  kind: string;
  item: string;
  since: number;
  first: number;
  seen: number;
  calm?: number;
  gone?: number;
  issue?: string;
  cause?: Entry;
}
export interface Out {
  raise(draft: Draft): Issue;
  end(key: string, quietly: boolean): void;
}

export const createWatch = (core: Core, out: Out, isLost: (item: Item) => boolean = () => false) => {
  const entries = new Map<string, Entry>();
  const rules = createRules(core);
  const causes = createCauses(core);
  const begun = Date.now();
  const measures = createMeasures(core, (kind, id) => {
    const item = core.items.one(kind, id);
    if (item) look(item);
  });

  const targetOf = (rule: Rule, item: Item) => (rule.watch.sum ? undefined : item.id);
  const calmOf = ({ rule }: Entry) => Math.min(LONGEST_CALM, Math.max(CALM, lengthOf(rule.watch.for) / 2));
  const affected = (entry: Entry) => {
    const list = [...entries.values()].filter((other) => other !== entry && rootOf(other) === entry);
    const apps = new Set(
      list.flatMap(({ kind, item }) => (kind === 'app' ? [item] : (core.items.one(kind, item)?.app ?? []))),
    );
    return apps.size ? `${many(apps.size, 'app')} affected` : undefined;
  };
  const rootOf = (entry: Entry): Entry | undefined => {
    let root = entry.cause;
    for (let i = 0; root?.cause && i < 5; i++) root = root.cause;
    return root;
  };
  const leadsTo = (from: Entry, entry: Entry) => {
    for (let at: Entry | undefined = from, i = 0; at && i < 6; at = at.cause, i++) if (at === entry) return true;
    return false;
  };
  const fixOf = ({ watch }: Rule, item: Item): Issue['fix'] => {
    if (!watch.fix || item.cannot?.includes(watch.fix)) return undefined;
    const record = item as unknown as Record<string, unknown>;
    for (const { plugin } of item.from) {
      const action = core.plugins
        .loaded(plugin)
        ?.entry.actions.find(({ id, on }) => id === watch.fix && on === item.kind);
      const fits = Object.entries(action?.when ?? {}).every(([field, values]) => values.includes(record[field]));
      if (action && fits) return { action: action.id, label: action.name };
    }
    return undefined;
  };
  const draftOf = (entry: Entry, item: Item): Draft => {
    const { rule } = entry;
    const { units } = core.settings.get();
    const own: Record<string, string> = {};
    const { kind, watch, field } = rule;
    const record = item as unknown as Record<string, unknown>;
    if (watch.sum) {
      const total = stillSeen(core.items.all(kind.id)).reduce(
        (sum, one) => sum + (Number((one as unknown as Record<string, unknown>)[watch.field]) || 0),
        0,
      );
      own[watch.field] = valueText(field, total, {}, units);
    }
    const title = fill(watch.title, kind, item, units, own) ?? item.name;
    const left = Number(record[watch.field]) - Date.now();
    const time =
      field.type === 'time' && watch.below !== undefined
        ? left > 0
          ? `Expires in ${durationText(left)}`
          : 'Expired'
        : undefined;
    const full = watch.within && measures.fullIn(kind.id, item.id, watch.field, Number(field.of && record[field.of]));
    const rise =
      field.counter && !watch.sum ? measures.increase(kind.id, item.id, watch.field, Number(record[watch.field])) : 0;
    const why =
      (full ? `Full in ${durationText(full)}` : undefined) ??
      fill(watch.why, kind, item, units, own) ??
      affected(entry) ??
      time ??
      (rise ? `${Math.round(rise)} in 24 hours` : undefined);
    const app = item.kind === 'app' ? item.id : item.app;
    const fix = watch.sum ? undefined : fixOf(rule, item);
    return {
      ...{ rule: rule.id, tone: watch.tone, title, kind: kind.id, since: entry.since },
      ...(targetOf(rule, item) !== undefined && { on: item.id }),
      ...(app !== undefined && !watch.sum && { app }),
      ...(why && { why }),
      ...(fix && { fix }),
    };
  };
  const outs = () => [...entries.values()].filter(({ rule, calm }) => rule.outage && calm === undefined);

  const isFull = ({ kind, item, rule }: Entry) =>
    [...entries.values()].some(
      (other) =>
        other.kind === kind &&
        other.item === item &&
        other.issue &&
        other.rule.field === rule.field &&
        !other.rule.watch.within,
    );
  const isHidden = (entry: Entry) =>
    (entry.rule.watch.within !== undefined && isFull(entry)) ||
    (!entry.rule.outage &&
      !entry.rule.watch.sum &&
      [...entries.values()].some(({ rule, kind, item }) => rule.outage && kind === entry.kind && item === entry.item));

  const show = (entry: Entry) => {
    const item = core.items.one(entry.kind, entry.item);
    if (!item) return;
    entry.issue = out.raise(draftOf(entry, item)).id;
  };
  const drop = (key: string, entry: Entry, quietly: boolean) => {
    entries.delete(key);
    if (entry.issue) out.end(key, quietly);
    if (!entry.rule.outage) return;
    for (const other of entries.values())
      if (other.cause === entry) {
        other.cause = undefined;
        other.first = Date.now();
      }
    const root = rootOf(entry);
    if (root?.issue) show(root);
  };

  const settle = (key: string, entry: Entry, now: number) => {
    if (entry.gone !== undefined) {
      if (now - entry.gone >= GONE && now - begun >= START_GRACE) drop(key, entry, true);
      return;
    }
    if (entry.calm !== undefined) {
      if (now - entry.calm >= (entry.issue ? calmOf(entry) : BRIEF)) drop(key, entry, false);
      return;
    }
    if (entry.issue || now - entry.first < lengthOf(entry.rule.watch.for)) return;
    if (entry.rule.state && now - entry.seen < LEAST_SEEN) return;
    const item = core.items.one(entry.kind, entry.item);
    if (!item) return;
    if (entry.rule.state && isLost(item)) {
      entry.first = now;
      return;
    }
    if (isHidden(entry)) return;
    const cause = entry.rule.state ? causes.explains(item, outs()) : undefined;
    if (cause && !leadsTo(cause, entry)) {
      if (entry.cause === cause) return;
      entry.cause = cause;
      const root = rootOf(entry);
      if (root?.issue) show(root);
      return;
    }
    entry.cause = undefined;
    show(entry);
    if (entry.rule.outage) absorb(entry);
  };
  const absorb = (cause: Entry) => {
    for (const [key, entry] of entries) {
      if (entry === cause || !entry.issue) continue;
      if (isHidden(entry)) {
        out.end(key, true);
        entry.issue = undefined;
        continue;
      }
      if (!entry.rule.state) continue;
      const item = core.items.one(entry.kind, entry.item);
      if (!item || causes.explains(item, [cause]) !== cause) continue;
      out.end(key, true);
      entry.issue = undefined;
      entry.cause = cause;
    }
    show(cause);
  };

  const look = (item: Item, only?: (rule: Rule) => boolean) => {
    const list = rules.of(item.kind);
    if (!list.length) return;
    const settings = core.settings.get();
    const silent = rules.silent(item);
    const now = Date.now();
    for (const rule of list) {
      if (only && !only(rule)) continue;
      const key = keyOf(rule.id, targetOf(rule, item));
      const entry = entries.get(key);
      if (item.lost !== undefined && !rule.watch.sum) {
        if (entry) entry.gone ??= now;
        continue;
      }
      const verdict = silent ? 'off' : judge(rule, item, () => core.items.all(item.kind), settings, measures);
      if (verdict === 'yes') {
        if (entry) {
          Object.assign(entry, { calm: undefined, gone: undefined, item: item.id });
          if (entry.issue && isHidden(entry)) {
            out.end(key, true);
            entry.issue = undefined;
          } else if (entry.issue) show(entry);
          continue;
        }
        const changed = Number((item as unknown as { since?: number }).since);
        const since = rule.outage && changed > 0 && changed < now ? changed : now;
        const fresh: Entry = { rule, kind: item.kind, item: item.id, since, first: since, seen: now };
        entries.set(key, fresh);
        if (!lengthOf(rule.watch.for) && !rule.state) settle(key, fresh, now);
      } else if (entry && verdict === 'off') drop(key, entry, true);
      else if (entry) {
        entry.gone = undefined;
        if (verdict === 'no') entry.calm ??= now;
        if (!entry.issue && verdict === 'no' && !lengthOf(rule.watch.for)) drop(key, entry, true);
      }
    }
  };

  return {
    look,
    gone(kind: string, ids: string[]) {
      const lost = new Set(ids);
      for (const entry of entries.values())
        if (entry.kind === kind && lost.has(entry.item) && !entry.rule.watch.sum) entry.gone ??= Date.now();
      for (const id of ids) measures.forget(kind, id);
    },
    restore(issues: Iterable<Issue>) {
      for (const issue of issues) {
        if (entries.has(keyOf(issue.rule, issue.on))) continue;
        const rule = issue.kind && rules.of(issue.kind).find(({ id }) => id === issue.rule);
        if (!rule) continue;
        const item = issue.on ?? '';
        const { since, id } = issue;
        const entry: Entry = { rule, kind: rule.kind.id, item, since, first: since, seen: since, issue: id };
        if (issue.on && !core.items.one(rule.kind.id, item)) entry.gone = Date.now();
        entries.set(keyOf(rule.id, issue.on), entry);
      }
    },
    has: (key: string) => entries.has(key),
    settled: () => Date.now() - begun >= START_GRACE,
    again(only?: (rule: Rule) => boolean) {
      if (!only) rules.forget();
      for (const [kind, list] of rules.all()) {
        if (only && !list.some(only)) continue;
        const items = core.items.all(kind);
        if (list.every(({ watch }) => watch.sum)) {
          if (items[0]) look(items[0], only);
        } else for (const item of items) look(item, only);
        if (!items.length)
          for (const [key, entry] of entries) if (entry.kind === kind && entry.rule.watch.sum) drop(key, entry, false);
      }
    },
    tick() {
      const now = Date.now();
      for (const [key, entry] of [...entries].sort(([, a], [, b]) => a.since - b.since))
        if (entries.get(key) === entry) settle(key, entry, now);
      return measures.work();
    },
    size: () => entries.size,
  };
};
export type Watch = ReturnType<typeof createWatch>;
