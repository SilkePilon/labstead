import type { FieldInfo, FieldType, Json, JsonObject } from '@labstead/sdk';
import type { Shape } from './kinds.ts';

export type Draft = JsonObject & { id: string; name: string };
type Report = (where: string, what: string) => void;
type Clean = (value: Json, field: FieldInfo, where: string, report: Report) => Json | undefined;

const MOST_ENTRIES = 2000;
const MOST_TEXT = 100_000;
const FIRST_MILLISECOND = 100_000_000_000;

const show = (value: unknown) => {
  const text = JSON.stringify(value) ?? 'nothing';
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
};
const wrong = (report: Report, where: string, wanted: string, value: unknown) => {
  report(where, `needs ${wanted}, got ${show(value)}`);
  return undefined;
};

const text: Clean = (value, _field, where, report) => {
  if (typeof value === 'string') return value.length > MOST_TEXT ? value.slice(0, MOST_TEXT) : value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return wrong(report, where, 'text', value);
};

const readNumber = (value: Json) => {
  if (typeof value === 'number') return value;
  return typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
};
const number: Clean = (value, _field, where, report) => {
  const found = readNumber(value);
  return Number.isFinite(found) ? found : wrong(report, where, 'a number', value);
};
const whole: Clean = (value, field, where, report) => {
  const found = number(value, field, where, report);
  return typeof found === 'number' ? Math.round(found) : undefined;
};
const percent: Clean = (value, field, where, report) => {
  const found = number(value, field, where, report);
  return typeof found === 'number' ? Math.min(100, Math.max(0, found)) : undefined;
};
const time: Clean = (value, _field, where, report) => {
  const plain = readNumber(value);
  const found = Number.isFinite(plain) ? plain : Date.parse(String(value));
  if (!Number.isFinite(found) || found <= 0) return wrong(report, where, 'a time in milliseconds', value);
  return Math.round(found < FIRST_MILLISECOND ? found * 1000 : found);
};
const flag: Clean = (value, _field, where, report) => {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === 'true') return true;
  if (value === 0 || value === 'false') return false;
  return wrong(report, where, 'true or false', value);
};

const pickFrom = (allowed: Record<string, unknown>, value: Json) => {
  const name = String(value);
  if (Object.hasOwn(allowed, name)) return name;
  const plain = name.toLowerCase().replace(/[\s_-]/g, '');
  return Object.keys(allowed).find((id) => id.toLowerCase() === plain);
};
const oneOf: Clean = (value, field, where, report) => {
  const allowed = field.states ?? field.choices ?? {};
  return pickFrom(allowed, value) ?? wrong(report, where, `one of ${Object.keys(allowed).join(', ')}`, value);
};
const link: Clean = (value, _field, where, report) => {
  const good = typeof value === 'string' && /^(https?|ssh|git):\/\//i.test(value) && URL.canParse(value);
  return good ? value : wrong(report, where, 'an address that starts with http:// or https://', value);
};

const listOf =
  (clean: Clean): Clean =>
  (value, field, where, report) => {
    const list = Array.isArray(value) ? value : [value];
    const cleaned: Json[] = [];
    for (const entry of list.slice(0, MOST_ENTRIES)) {
      if (entry === null || entry === '') continue;
      const good = clean(entry, field, where, report);
      if (good !== undefined) cleaned.push(good);
    }
    return cleaned;
  };
const row: Clean = (value, field, where, report) => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return wrong(report, where, 'a row', value);
  return cleanFields(value, Object.entries(field.fields ?? {}), where, report);
};
const point: Clean = (value, _field, where, report) =>
  Array.isArray(value) && value.length === 3 && value.every((part) => Number.isFinite(part))
    ? value
    : wrong(report, where, 'three numbers', value);
const secret: Clean = (_value, _field, where, report) => {
  report(where, 'is a secret and is left out');
  return undefined;
};

const cleaners: Record<FieldType, Clean> = {
  text,
  address: text,
  logo: text,
  version: text,
  ref: text,
  link,
  number,
  rate: number,
  duration: number,
  temperature: number,
  power: number,
  energy: number,
  money: number,
  count: whole,
  bytes: whole,
  percent,
  time,
  flag,
  state: oneOf,
  choice: oneOf,
  choices: listOf(oneOf),
  texts: listOf(text),
  addresses: listOf(text),
  refs: listOf(text),
  rows: listOf(row),
  points: listOf(point),
  secret,
};

export const cleanValue = (value: Json, field: FieldInfo, where: string, report: Report) =>
  cleaners[field.type](value, field, where, report);

function cleanFields(from: JsonObject, fields: [string, FieldInfo][], where: string, report: Report): JsonObject {
  const cleaned: JsonObject = {};
  for (const [name, field] of fields) {
    const value = from[name];
    if (value === undefined || value === null) continue;
    const good = cleaners[field.type](value, field, `${where}.${name}`, report);
    if (good !== undefined) cleaned[name] = good;
  }
  return cleaned;
}

const baseTypes: [string, FieldInfo][] = [
  ['link', { type: 'link' }],
  ['logo', { type: 'logo' }],
  ['app', { type: 'ref', kind: 'app' }],
  ['machine', { type: 'ref', kind: 'machine' }],
  ['cannot', { type: 'texts' }],
];
const idOf = (value: Json | undefined) =>
  typeof value === 'number' || (typeof value === 'string' && value !== '') ? String(value).slice(0, 300) : undefined;

export function cleanItem(raw: Json, shape: Shape, details: boolean, report: Report): Draft | undefined {
  const { kind } = shape;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return wrong(report, kind.id, 'an object', raw);
  const id = idOf(raw.id) ?? (kind.single ? kind.id : undefined);
  if (id === undefined) return wrong(report, `${kind.id}.id`, 'text', raw.id);
  const named = idOf(raw.name);
  const draft = { id, name: named ?? (kind.single ? kind.name : id) } as Draft;
  if (details && named === undefined) draft.name = '';
  Object.assign(draft, cleanFields(raw, baseTypes, kind.id, report), cleanFields(raw, shape.fields, kind.id, report));
  if (draft.cannot) draft.cannot = (draft.cannot as string[]).map((name) => (name === 'runner' ? 'run' : name));
  for (const name of Object.keys(raw)) if (!shape.known.has(name)) report(`${kind.id}.${name}`, 'is not a field');
  if (!details)
    for (const [name, field] of shape.fields)
      if (!field.optional && draft[name] === undefined && raw[name] == null) report(`${kind.id}.${name}`, 'is missing');
  return draft;
}

export function isSame(a: Json | undefined, b: Json | undefined): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    return a.every((entry, index) => isSame(entry, b[index]));
  }
  if (Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => isSame(a[key], b[key]));
}
