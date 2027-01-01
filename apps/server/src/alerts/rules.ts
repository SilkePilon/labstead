import type { Settings } from '@labstead/protocol';
import { type FieldInfo, type Item, type Kind, share, stillSeen, type Watchdog, warningTime } from '@labstead/sdk';
import type { Core } from '../core.ts';
import type { Measures } from './measures.ts';
import { DAY, lengthOf, WEEK } from './time.ts';

const GIGABYTE = 1e9;
const MARGIN = 0.03;
const OLDEST_RULES = 60_000;

export interface Rule {
  id: string;
  kind: Kind;
  watch: Watchdog;
  field: FieldInfo;
  state: boolean;
  outage: boolean;
  slow: boolean;
}
export type Verdict = 'yes' | 'no' | 'unknown' | 'off';

export const createRules = (core: Core) => {
  let known = new Map<string, Rule[]>();
  let read = 0;

  const ruleOf = (id: string, kind: Kind, watch: Watchdog): Rule | undefined => {
    const field = kind.fields[watch.field];
    if (!field) return undefined;
    const state = watch.is !== undefined;
    return {
      ...{ id, kind, watch, field, state },
      outage: state && watch.field === kind.state && watch.tone === 'bad',
      slow: Boolean(watch.within || watch.sum || field.counter || field.type === 'time'),
    };
  };
  const readAll = () => {
    const found = new Map<string, Rule[]>();
    const add = (rule: Rule | undefined) => {
      if (rule) found.set(rule.kind.id, [...(found.get(rule.kind.id) ?? []), rule]);
    };
    for (const kind of core.items.kinds())
      for (const [id, watch] of Object.entries(kind.watch ?? {})) add(ruleOf(`${kind.id}.${id}`, kind, watch));
    for (const { id: plugin, on, alerts } of core.plugins.states()) {
      if (!on || !alerts) continue;
      for (const { id, on: kindId, ...watch } of core.plugins.loaded(plugin)?.entry.alerts ?? []) {
        const kind = core.items.kind(kindId);
        if (kind) add(ruleOf(`${plugin}.${id}`, kind, watch));
      }
    }
    for (const list of found.values())
      list.sort((a, b) => Number(Boolean(a.watch.within)) - Number(Boolean(b.watch.within)));
    return found;
  };
  return {
    all() {
      if (Date.now() - read > OLDEST_RULES) {
        known = readAll();
        read = Date.now();
      }
      return known;
    },
    of(kind: string): Rule[] {
      return this.all().get(kind) ?? [];
    },
    forget() {
      read = 0;
    },
    silent(item: Item) {
      return item.from.length > 0 && item.from.every(({ plugin }) => core.plugins.state(plugin)?.alerts === false);
    },
  };
};
export type Rules = ReturnType<typeof createRules>;

const limitOf = ({ watch, field }: Rule, settings: Settings): number | null | undefined => {
  const own = watch.above ?? watch.below;
  if (!watch.limit) return own;
  if (watch.limit === 'jobs' || watch.limit === 'updates') return settings.alerts[watch.limit] ? own : null;
  const chosen = settings.limits[watch.limit];
  if (chosen === undefined || chosen === null) return chosen === null ? null : own;
  if (watch.within) return chosen * WEEK;
  if (field.type === 'time') return chosen * DAY;
  return field.type === 'bytes' && !field.of ? chosen * GIGABYTE : chosen;
};

const compared = (value: number, limit: number, above: boolean, margin: number): Verdict => {
  if (above ? value >= limit : value <= limit) return 'yes';
  return (above ? value < limit * (1 - margin) : value > limit * (1 + margin)) ? 'no' : 'unknown';
};

export const judge = (rule: Rule, item: Item, items: () => Item[], settings: Settings, measures: Measures): Verdict => {
  const { watch, field, kind } = rule;
  const limit = limitOf(rule, settings);
  if (limit === null) return 'off';
  const record = item as unknown as Record<string, unknown>;
  const value = record[watch.field];
  if (watch.is) {
    if (value === undefined || value === null) return 'unknown';
    if (watch.is.includes(String(value))) return 'yes';
    return field.states?.[String(value)]?.tone === 'busy' ? 'unknown' : 'no';
  }
  if (watch.sum) {
    const total = stillSeen(items()).reduce(
      (sum, one) => sum + (Number((one as unknown as Record<string, unknown>)[watch.field]) || 0),
      0,
    );
    return compared(total, limit!, watch.above !== undefined, MARGIN);
  }
  if (typeof value !== 'number') return 'unknown';
  if (watch.within) {
    const size = field.of && record[field.of];
    if (typeof size !== 'number') return 'unknown';
    const fullIn = measures.fullIn(kind.id, item.id, watch.field, size);
    if (fullIn === undefined) return 'unknown';
    return compared(fullIn, limit ?? lengthOf(watch.within), false, MARGIN);
  }
  if (limit === undefined) return 'unknown';
  const above = watch.above !== undefined;
  if (field.type === 'time') {
    if (above) return compared(Date.now() - value, limit, true, 0);
    const from = watch.life ? (record[watch.life] as number | undefined) : undefined;
    return compared(value - Date.now(), warningTime(limit, from, value), false, 0);
  }
  if (field.counter) {
    const rise = measures.increase(kind.id, item.id, watch.field, value);
    return rise === undefined ? 'unknown' : compared(rise, limit, above, 0);
  }
  const measured = field.of ? share(value, record[field.of] as number | undefined) : value;
  return measured === undefined ? 'unknown' : compared(measured, limit, above, MARGIN);
};
