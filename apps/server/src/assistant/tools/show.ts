import type { Issue } from '@labstead/protocol';
import { type FieldInfo, type Item, isMeasured, type Kind, labelOf } from '@labstead/sdk';
import { measure, say } from '@labstead/sdk/recipe';
import type { Core } from '../../core.ts';
import { distance, moment, unitsOf } from './clock.ts';
import type { Ability, Sight } from './sight.ts';
import { oneLine, redact } from './text.ts';

const get = (item: Item, field: string): unknown => (item as unknown as Record<string, unknown>)[field];

export const number = (value: number, field: FieldInfo, name: string, core: Core) =>
  say(measure(value, field, name, unitsOf(core.settings.get())));

export const person = (id: string, kind: string, sight: Sight) => {
  if (sight.hides(kind, id)) return undefined;
  const name = sight.nameOf(kind, id);
  return name && name !== id ? `${oneLine(name, 60)} (${id})` : oneLine(id, 60);
};

export interface Wish {
  long?: boolean;
  text?: number;
}
export function write(
  item: Item,
  key: string,
  field: FieldInfo,
  core: Core,
  sight: Sight,
  { long = false, text = 160 }: Wish = {},
): string | undefined {
  const raw = get(item, key);
  if (raw === undefined || raw === null || raw === '' || field.type === 'secret') return undefined;
  const words = (value: unknown) => oneLine(redact(String(value)), text);
  switch (field.type) {
    case 'state': {
      const label = field.states?.[String(raw)]?.label;
      return label && label.toLowerCase() !== String(raw).toLowerCase() ? `${raw} (${label})` : words(raw);
    }
    case 'choice':
      return field.choices?.[String(raw)] ?? words(raw);
    case 'flag':
      return raw ? 'yes' : 'no';
    case 'time':
      return long ? `${moment(Number(raw), core.settings.get())} (${distance(Number(raw))})` : distance(Number(raw));
    case 'ref':
      return person(String(raw), field.kind ?? '', sight);
    case 'refs':
    case 'choices':
    case 'texts':
    case 'addresses': {
      const list = (Array.isArray(raw) ? raw : [raw]).flatMap((one) =>
        field.type === 'refs'
          ? (person(String(one), field.kind ?? '', sight) ?? [])
          : (field.choices?.[String(one)] ?? words(one)),
      );
      const most = long ? 20 : 4;
      return list.length
        ? list.slice(0, most).join(', ') + (list.length > most ? ` and ${list.length - most} more` : '')
        : undefined;
    }
    case 'rows': {
      const list = (Array.isArray(raw) ? raw : []) as Record<string, unknown>[];
      const most = long ? 12 : 3;
      const rows = list.slice(0, most).map((row) =>
        Object.entries(field.fields ?? {})
          .flatMap(([name, inner]) => {
            const value = write(row as unknown as Item, name, inner, core, sight, { long, text: 90 });
            return value === undefined ? [] : [`${name} ${value}`];
          })
          .join(' '),
      );
      return rows.length
        ? `[${rows.join('; ')}]${list.length > most ? ` and ${list.length - most} more` : ''}`
        : undefined;
    }
    case 'points':
      return undefined;
  }
  if (isMeasured(field) && typeof raw === 'number') {
    const unit =
      key === 'value' && typeof get(item, 'unit') === 'string' ? { ...field, unit: String(get(item, 'unit')) } : field;
    const own = number(raw, unit, key, core);
    const whole = field.of ? get(item, field.of) : undefined;
    return typeof whole === 'number' && whole > 0
      ? `${own}${field.unit === 'cores' ? `, limit ${whole} cores` : ` of ${number(whole, unit, key, core)}`} (${say(measure((raw / whole) * 100, { type: 'percent' }))})`
      : own + (field.counter ? ' in total' : '');
  }
  return words(raw);
}

export const plainFields = (kind: Kind) =>
  Object.entries(kind.fields).filter(
    ([, field]) => !field.hidden && field.type !== 'secret' && field.type !== 'points',
  );

export const isLong = (item: Item, kind: Kind) =>
  plainFields(kind).some(([key, field]) => field.type === 'text' && String(get(item, key) ?? '').length > 80);

export const title = (item: Item) => (item.name === item.id ? item.id : `${oneLine(item.name, 80)} (${item.id})`);

const ofInput = (name: string, field: FieldInfo) => {
  const options = Object.keys(field.choices ?? {});
  const type = options.length ? options.join('|') : field.type;
  return `${name}${field.optional || field.default !== undefined ? '?' : ''}: ${type}`;
};
export const inputsOf = (input: Record<string, FieldInfo> | undefined) =>
  Object.entries(input ?? {})
    .map(([name, field]) => ofInput(name, field))
    .join(', ');
export const signature = (action: Ability, rule?: string) => {
  const input = inputsOf(action.input);
  return `${action.call}${input ? `(${input})` : ''}: ${action.name}${action.what ? `, ${action.what}` : ''}${rule === 'ask' ? ' [needs approval]' : ''}`;
};

export const issueLine = (issue: Issue, sight: Sight) => {
  const on = issue.on && issue.kind ? person(issue.on, issue.kind, sight) : undefined;
  return [
    `- [${issue.tone === 'bad' ? 'outage' : 'needs attention'}] ${oneLine(issue.title, 120)}`,
    issue.why && oneLine(redact(issue.why), 200),
    on && `on ${issue.kind} ${on}`,
    `since ${distance(issue.since)}`,
    issue.muted && 'muted',
    `issue id ${issue.id}`,
  ]
    .filter(Boolean)
    .join(', ');
};

const shape = (key: string, field: FieldInfo) => {
  const marks: string[] = [];
  if (field.states) marks.push(Object.keys(field.states).join('|'));
  else if (field.choices) marks.push(Object.keys(field.choices).join('|'));
  else if (field.type !== 'text') marks.push(field.type);
  if (field.unit) marks.push(field.unit);
  if (field.of) marks.push(`of ${field.of}`);
  if (field.counter) marks.push('counter');
  if (field.history) marks.push('history');
  return marks.length ? `${key} (${marks.join(', ')})` : key;
};
export const kindLine = (kind: Kind) =>
  `- ${kind.id}: ${kind.what}. Fields: ${plainFields(kind)
    .map(([key, field]) => shape(key, field))
    .join(', ')}`;
export const kindShort = (kind: Kind) =>
  `- ${kind.id}: ${kind.what}. ${plainFields(kind)
    .map(([key, field]) => (key === kind.state ? `${key} (${Object.keys(field.states ?? {}).join('|')})` : key))
    .join(', ')}`;
export const labelIn = (kind: Kind, key: string) => labelOf(key, kind.fields[key]);
