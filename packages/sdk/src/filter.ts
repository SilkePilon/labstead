import { type FieldInfo, isMeasured } from './fields.ts';
import type { Item, Kind } from './kind.ts';
import { parseAmount, spanOf } from './measure.ts';

export interface FilterTools {
  now: number;
  nameOf?: (kind: string, id: string) => string | undefined;
  value?: (item: Item) => number | null;
}
export type Test = (item: Item, tools: FilterTools) => boolean;
export type Filter = { ok: true; test: Test } | { ok: false; fault: string };

const base: Record<string, FieldInfo> = {
  id: { type: 'text' },
  name: { type: 'text' },
  app: { type: 'ref', kind: 'app' },
  machine: { type: 'ref', kind: 'machine' },
};
export const readField = (item: Item, field: string): unknown => (item as unknown as Record<string, unknown>)[field];
const numberIn = (item: Item, field: string) => {
  const value = readField(item, field);
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
};
const same = (text: unknown) => String(text).trim().toLowerCase();
const bare = (text: string) => text.trim().replace(/^(["'])(.*)\1$/, '$2');

const textsOf = (item: Item, key: string, field: FieldInfo, { nameOf }: FilterTools): string[] => {
  const value = readField(item, key);
  if (value === undefined || value === null) return [];
  const list = Array.isArray(value) ? value : [value];
  return list.flatMap((one) => {
    const text = typeof one === 'object' ? JSON.stringify(one) : String(one);
    const label = field.states?.[text]?.label ?? field.choices?.[text];
    const name = field.kind ? nameOf?.(field.kind, text) : undefined;
    return [text, label, name].filter((part): part is string => part !== undefined).map(same);
  });
};

const operators = [
  ['older than', /\s+older\s+than\s+/i],
  ['newer than', /\s+newer\s+than\s+/i],
  ['within', /\s+within\s+/i],
  ['is not', /\s*(?:\s+is\s+not\s+|!=)\s*/i],
  ['has not', /\s+has\s+not\s+/i],
  ['>=', /\s*>=\s*/],
  ['<=', /\s*<=\s*/],
  ['>', /\s*>\s*/],
  ['<', /\s*<\s*/],
  ['is', /\s*(?:\s+is\s+|=)\s*/i],
  ['has', /\s+has\s+/i],
] as const;
type Operator = (typeof operators)[number][0];
const compare: Partial<Record<Operator, (a: number, b: number) => boolean>> = {
  '>': (a, b) => a > b,
  '<': (a, b) => a < b,
  '>=': (a, b) => a >= b,
  '<=': (a, b) => a <= b,
};

function split(text: string): { key: string; operator: Operator; value: string } | undefined {
  for (const [operator, pattern] of operators) {
    const hit = pattern.exec(text);
    if (hit?.index) {
      return { key: text.slice(0, hit.index).trim(), operator, value: text.slice(hit.index + hit[0].length).trim() };
    }
  }
  return undefined;
}

const known = (field: FieldInfo) => ({ ...field.states, ...field.choices });
const choicesOf = (field: FieldInfo) =>
  Object.entries(known(field)).flatMap(([id, label]) => [
    same(id),
    same(typeof label === 'string' ? label : label.label),
  ]);

function condition(text: string, kind: Kind, source?: FieldInfo): Test | string {
  const part = split(text);
  if (!part) {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    return (item, tools) => {
      const all = [
        item.name,
        ...textsOf(item, 'machine', base.machine!, tools),
        ...textsOf(item, 'app', base.app!, tools),
      ];
      return words.every((word) => all.some((one) => one.toLowerCase().includes(word)));
    };
  }
  const { key, operator, value } = part;
  const field = key === 'value' ? source : (kind.fields[key] ?? base[key]);
  if (!field || (field.hidden && !base[key]) || field.type === 'secret') {
    const names = Object.keys(kind.fields).filter((name) => !kind.fields[name]!.hidden);
    return `"${key}" is not a field of ${kind.id}. Fields: name, ${names.join(', ')}`;
  }
  const wanted = bare(value);
  if (!wanted) return `"${text}" has no value`;
  const read = (item: Item, tools: FilterTools) =>
    key === 'value' ? (tools.value?.(item) ?? undefined) : numberIn(item, key);

  if (operator === 'older than' || operator === 'newer than' || operator === 'within') {
    const span = spanOf(wanted);
    if (field.type !== 'time') return `"${key}" is not a time, so "${operator}" can not be used`;
    if (span === undefined) return `"${wanted}" is not a period. Write 30m, 24h, 7d or 1y`;
    return (item, tools) => {
      const at = read(item, tools);
      if (at === undefined) return false;
      if (operator === 'within') return at >= tools.now && at - tools.now <= span;
      const age = tools.now - at;
      return operator === 'older than' ? age > span : age >= 0 && age <= span;
    };
  }
  const order = compare[operator];
  if (order) {
    if (!isMeasured(field)) return `"${key}" is not a number, so "${operator}" can not be used`;
    const amount = parseAmount(wanted, field);
    if (!amount) return `"${wanted}" does not fit ${key} (${field.type}${field.unit ? `, ${field.unit}` : ''})`;
    return (item, tools) => {
      const number = read(item, tools);
      if (number === undefined) return false;
      if (!amount.share) return order(number, amount.value);
      const whole = numberIn(item, field.of!);
      return whole !== undefined && whole > 0 && order((number / whole) * 100, amount.value);
    };
  }
  const not = operator === 'is not' || operator === 'has not';
  if (/^(empty|nothing|none|unknown)$/i.test(wanted) && !choicesOf(field).includes(same(wanted))) {
    return (item) => {
      const value = readField(item, key);
      const empty = value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);
      return empty !== not;
    };
  }
  if (field.type === 'flag') {
    if (!/^(true|false|yes|no|on|off)$/i.test(wanted)) return `"${key}" is true or false, not "${wanted}"`;
    const on = /^(true|yes|on)$/i.test(wanted);
    return (item) => (readField(item, key) === on) !== not;
  }
  if (isMeasured(field)) {
    const amount = parseAmount(wanted, field);
    if (!amount || operator.startsWith('has')) return `"${wanted}" does not fit ${key} (${field.type})`;
    return (item, tools) => (read(item, tools) === amount.value) !== not;
  }
  const options = wanted.split(/\s*\|\s*|\s+or\s+/i).map((option) => same(bare(option)));
  const allowed = choicesOf(field);
  const wrong = allowed.length ? options.find((option) => !allowed.includes(option)) : undefined;
  if (wrong !== undefined) return `"${wrong}" is not a ${key}. Use: ${Object.keys(known(field)).join(', ')}`;
  const loose = operator.startsWith('has');
  return (item, tools) => {
    const values = textsOf(item, key, field, tools);
    const hit = options.some((option) => values.some((one) => (loose ? one.includes(option) : one === option)));
    return hit !== not;
  };
}

export function parseFilter(text: string | undefined, kind: Kind, source?: FieldInfo): Filter {
  const tests: Test[] = [];
  for (const part of (text ?? '').split(/\s+and\s+|\s*;\s*/i)) {
    if (!part.trim()) continue;
    const test = condition(part.trim(), kind, source);
    if (typeof test === 'string') return { ok: false, fault: test };
    tests.push(test);
  }
  return { ok: true, test: (item, tools) => tests.every((test) => test(item, tools)) };
}
