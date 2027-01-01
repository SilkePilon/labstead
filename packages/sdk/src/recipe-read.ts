import { average, emptyIn, growth, increase, type Point } from './derive.ts';
import { type FieldInfo, isMeasured, labelOf, type Tone } from './fields.ts';
import { type Filter, parseFilter, readField } from './filter.ts';
import type { Item, Kind, Watchdog } from './kind.ts';
import { type Amount, DAY, measure, plainUnits, spanOf, type Units } from './measure.ts';
import type { Recipe } from './recipe.ts';

export { parseFilter } from './filter.ts';
export * from './measure.ts';

export const ways = ['share', 'left', 'full', 'growth', 'mean', 'high', 'low', 'cost'] as const;
export type Way = (typeof ways)[number];

export interface RecipeSource {
  reads: string;
  kind: string;
  field: string;
  way?: Way | 'count' | 'rise' | 'age';
  label: string;
  value: Pick<FieldInfo, 'type' | 'unit'>;
  from: FieldInfo;
  past: number | null;
}
export interface RecipeQuestion {
  id: string;
  what: string;
  plugin: string;
  output: Record<string, FieldInfo>;
}
export const questionKind = ({ plugin, id, what, output }: RecipeQuestion): Kind => ({
  id: `${plugin}:${id}`,
  name: 'Row',
  plural: 'Rows',
  what,
  icon: 'chart',
  group: 'General',
  fields: output as Kind['fields'],
});
export const questionOf = (reads: string): string | undefined => {
  const [kind = ''] = reads.split('.');
  return kind.includes(':') ? kind.replace(':', '.') : undefined;
};
export function answerItems(kind: Kind, answer: unknown, now: number): Item[] {
  const first = Object.keys(kind.fields).find((key) => kind.fields[key]!.type === 'text');
  return (Array.isArray(answer) ? answer : []).flatMap((row, i) => {
    if (!row || typeof row !== 'object') return [];
    const one = row as Record<string, unknown>;
    const name = String(one.name ?? (first && one[first]) ?? i + 1);
    return [
      { ...one, id: String(one.id ?? `${name} ${i}`), name, kind: kind.id, from: [], seen: now } as unknown as Item,
    ];
  });
}

const LONG: Record<string, number> = { full: 30 * DAY, growth: 30 * DAY };
const suffix: Record<Way, string> = {
  share: 'in use',
  left: 'free',
  full: 'full in',
  growth: 'per day',
  mean: 'average',
  high: 'highest',
  low: 'lowest',
  cost: 'cost per month',
};
const nothing: FieldInfo = { type: 'count' };

export function waysOf(field: FieldInfo): Way[] {
  const list: Way[] = [];
  const size = field.of !== undefined;
  const kept = Boolean(field.history) && !field.counter;
  if (size) list.push('share', 'left');
  if (size && kept) list.push('full');
  if (kept && field.type === 'percent' && field.better === 'high') list.push('full');
  if (kept) list.push('growth', 'mean', 'high', 'low');
  if (field.type === 'power') list.push('cost');
  return list;
}

export function sourceOf(
  reads: string,
  kindOf: (id: string) => Kind | undefined,
  period?: string,
): RecipeSource | string {
  const [kindId = '', field = '', way, ...rest] = reads.trim().split('.');
  const kind = kindOf(kindId);
  if (!kind) return `"${kindId}" is not a source`;
  if (!field || rest.length) return `"${reads}" has to look like ${kindId}.field or ${kindId}.count`;
  if (field === 'count' && way === undefined && !kind.fields.count) {
    return {
      reads,
      kind: kindId,
      field,
      way: 'count',
      label: kind.plural,
      value: { type: 'count', unit: kind.plural.toLowerCase() },
      from: nothing,
      past: null,
    };
  }
  const info = kind.fields[field];
  if (!info || info.hidden || info.type === 'secret') {
    const names = Object.keys(kind.fields).filter((name) => !kind.fields[name]!.hidden);
    return `"${field}" is not a field of ${kindId}. Use count or: ${names.join(', ')}`;
  }
  const span = spanOf(period ?? '') ?? DAY;
  const label = labelOf(field, info);
  const make = (kindOfWay: RecipeSource['way'], value: RecipeSource['value'], past: number | null = null) => ({
    reads,
    kind: kindId,
    field,
    ...(kindOfWay ? { way: kindOfWay } : {}),
    label: kindOfWay && kindOfWay in suffix ? `${label} ${suffix[kindOfWay as Way]}` : label,
    value,
    from: info,
    past,
  });
  if (way === undefined) {
    if (info.type === 'time') return make('age', { type: 'duration' });
    if (info.counter) return make('rise', info, span);
    return make(undefined, info);
  }
  const allowed = waysOf(info);
  if (!allowed.includes(way as Way)) {
    return `"${way}" does not work with ${kindId}.${field}. ${allowed.length ? `Use: ${allowed.join(', ')}` : 'Leave it out'}`;
  }
  switch (way as Way) {
    case 'share':
      return make('share', { type: 'percent' });
    case 'full':
      return make('full', { type: 'duration' }, info.of ? LONG.full : 180 * DAY);
    case 'growth':
      return make('growth', info, LONG.growth);
    case 'cost':
      return make('cost', { type: 'money' });
    case 'left':
      return make('left', info);
    default:
      return make(way as Way, info, span);
  }
}

export interface ReadTools {
  now: number;
  units?: Units;
  kindOf: (id: string) => Kind | undefined;
  nameOf?: (kind: string, id: string) => string | undefined;
  past?: (id: string) => readonly (readonly [time: number, value: number | null, ...rest: unknown[]])[] | undefined;
}
export interface RecipeRow {
  id: string;
  kind: string;
  name: string;
  logo?: string;
  value: number | null;
  says: Amount;
  tone?: 'look' | 'bad';
  lost?: number;
}
export interface Reading {
  source: RecipeSource;
  rows: RecipeRow[];
  headline: Amount | null;
  value: number | null;
  line: string | null;
  tone?: 'look' | 'bad';
}

const pointsOf = (list: ReturnType<NonNullable<ReadTools['past']>>): Point[] =>
  (list ?? []).flatMap(([time, value]) => (value === null ? [] : [[time, value] as const]));

export function numberOf(
  item: Item,
  source: RecipeSource,
  { now, units = plainUnits, past }: ReadTools,
): number | null {
  const raw = readField(item, source.field);
  const number = typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined;
  const whole = source.from.of ? readField(item, source.from.of) : undefined;
  const size = typeof whole === 'number' && whole > 0 ? whole : undefined;
  switch (source.way) {
    case 'count':
      return 1;
    case 'age':
      return number === undefined ? null : Math.abs(now - number);
    case 'share':
      return number === undefined || size === undefined ? null : (number / size) * 100;
    case 'left':
      return number === undefined || size === undefined ? null : Math.max(0, size - number);
    case 'cost':
      return number === undefined ? null : (number * 24 * 30.4 * units.energyPrice) / 1000;
    case undefined:
      return number ?? null;
  }
  const points = pointsOf(past?.(item.id));
  if (points.length < 2) return null;
  const values = points.map(([, value]) => value);
  switch (source.way) {
    case 'rise':
      return increase(points);
    case 'mean':
      return average(points) ?? null;
    case 'high':
      return Math.max(...values);
    case 'low':
      return Math.min(...values);
    case 'growth':
      return growth(points)?.perDay ?? null;
    case 'full':
      return (size === undefined ? emptyIn(points) : growth(points, size)?.fullIn) ?? null;
  }
}

const text = (item: Item, source: RecipeSource, nameOf: ReadTools['nameOf']): string => {
  const raw = readField(item, source.field);
  const { from } = source;
  if (raw === undefined || raw === null || source.way === 'count') return '';
  if (typeof raw === 'boolean') return raw ? 'Yes' : 'No';
  const list = Array.isArray(raw) ? raw : [raw];
  return list
    .filter((one) => typeof one !== 'object')
    .map((one) => {
      const key = String(one);
      return from.states?.[key]?.label ?? from.choices?.[key] ?? (from.kind && nameOf?.(from.kind, key)) ?? key;
    })
    .join(', ');
};

const toneOf = (item: Item, source: RecipeSource, value: number | null, kind: Kind): 'look' | 'bad' | undefined => {
  const strong = (tone: Tone | undefined) => (tone === 'look' || tone === 'bad' ? tone : undefined);
  const state = kind.state ? readField(item, kind.state) : undefined;
  const ofState = strong(kind.state ? kind.fields[kind.state]?.states?.[String(state)]?.tone : undefined);
  if (source.way === 'count' || source.field === kind.state) return ofState;
  const raw = readField(item, source.field);
  const size = source.from.of ? readField(item, source.from.of) : undefined;
  const level = source.from.of
    ? typeof raw === 'number' && typeof size === 'number' && size > 0
      ? (raw / size) * 100
      : null
    : source.way === 'rise' || source.way === undefined
      ? value
      : null;
  const over = (rule: Watchdog) =>
    rule.field === source.field &&
    !rule.sum &&
    source.from.type !== 'time' &&
    level !== null &&
    ((rule.above !== undefined && level > rule.above) || (rule.below !== undefined && level < rule.below));
  return Object.values(kind.watch ?? {}).find(over)?.tone;
};

export function readRecipe(recipe: Recipe, items: readonly Item[], tools: ReadTools): Reading | { fault: string } {
  const source = sourceOf(recipe.reads, tools.kindOf, recipe.period);
  if (typeof source === 'string') return { fault: source };
  const kind = tools.kindOf(source.kind)!;
  const filter: Filter = parseFilter(recipe.filter, kind, source.value as FieldInfo);
  if (!filter.ok) return { fault: filter.fault };
  const { units = plainUnits } = tools;
  const values = new Map<string, number | null>();
  const value = (item: Item) => {
    if (!values.has(item.id)) values.set(item.id, numberOf(item, source, tools));
    return values.get(item.id) ?? null;
  };
  const kept = items.filter((item) =>
    filter.test(item, { now: tools.now, value, ...(tools.nameOf ? { nameOf: tools.nameOf } : {}) }),
  );
  const numeric = source.way !== undefined || isMeasured(source.from);
  const rows: RecipeRow[] = kept.flatMap((item) => {
    const number = value(item);
    const words = numeric ? '' : text(item, source, tools.nameOf);
    if (source.way !== 'count' && number === null && !words) return [];
    const tone = item.lost === undefined ? toneOf(item, source, number, kind) : undefined;
    const own = source.from.unit === undefined && typeof readField(item, 'unit') === 'string';
    const shape =
      own && source.field === 'value' ? { ...source.value, unit: String(readField(item, 'unit')) } : source.value;
    return [
      {
        id: item.id,
        kind: source.kind,
        name: item.name,
        ...(item.logo ? { logo: item.logo } : {}),
        value: number,
        says:
          source.way === 'count'
            ? {
                value: kind.state
                  ? text(
                      item,
                      { ...source, way: undefined, field: kind.state, from: kind.fields[kind.state]! },
                      tools.nameOf,
                    )
                  : '',
                unit: '',
              }
            : numeric
              ? measure(number!, shape, source.field, units)
              : { value: words, unit: '' },
        ...(tone ? { tone } : {}),
        ...(item.lost === undefined ? {} : { lost: item.lost }),
      },
    ];
  });
  const way = recipe.sort === 'lowest' ? 1 : -1;
  const ageWay = recipe.sort === 'newest' && source.way === 'age' ? 1 : way;
  const byName = (a: RecipeRow, b: RecipeRow) => a.name.localeCompare(b.name, 'en', { numeric: true });
  const seen = new Map(kept.map((item) => [item.id, item.seen]));
  rows.sort((a, b) => {
    const known = Number(a.lost !== undefined) - Number(b.lost !== undefined);
    if (known !== 0) return known;
    if (!numeric || source.way === 'count') {
      return recipe.sort === 'newest' ? (seen.get(b.id) ?? 0) - (seen.get(a.id) ?? 0) || byName(a, b) : byName(a, b);
    }
    return ((a.value ?? 0) - (b.value ?? 0)) * ageWay || byName(a, b);
  });
  const current = rows.filter(({ lost }) => lost === undefined);
  const first = current[0];
  if (source.way === 'count') {
    const names = current.slice(0, 2).map((row) => row.name);
    const more = current.length - names.length;
    return {
      source,
      rows,
      value: current.length,
      headline: { value: String(current.length), unit: (current.length === 1 ? kind.name : kind.plural).toLowerCase() },
      line: first ? names.join(', ') + (more > 0 ? ` and ${more} more` : '') : null,
      ...(current.some((row) => row.tone === 'bad') ? { tone: 'bad' as const } : {}),
    };
  }
  if (!first) return { source, rows, value: null, headline: null, line: null };
  if (recipe.total && numeric) {
    const sum = current.reduce((all, row) => all + (row.value ?? 0), 0);
    const all = recipe.total === 'sum' ? sum : sum / current.length;
    return {
      source,
      rows,
      value: all,
      headline: measure(all, source.value, source.field, units),
      line: `${current.length} ${(current.length === 1 ? kind.name : kind.plural).toLowerCase()}`,
    };
  }
  return {
    source,
    rows,
    value: first.value,
    headline: first.says,
    line: first.name,
    ...(first.tone ? { tone: first.tone } : {}),
  };
}

export const targetsOf = (recipe: Recipe, reading: Reading): string[] => {
  const current = reading.rows.filter(({ lost }) => lost === undefined).map(({ id }) => id);
  return reading.source.way === 'count' || recipe.total ? current : current.slice(0, 1);
};
