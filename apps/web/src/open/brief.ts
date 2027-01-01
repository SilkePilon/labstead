import { type FieldInfo, isMeasured, labelOf } from '@labstead/sdk';
import type { Format } from '../format';
import { type AnyItem, kindOf } from '../live/kinds';

const empty = (value: unknown) =>
  value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);
const unsaid = new Set(['secret', 'points', 'logo', 'rows', 'state', 'ref', 'refs']);
export const isFact = (value: unknown, info: FieldInfo) =>
  !info.hidden && !empty(value) && !['secret', 'points', 'logo', 'rows', 'state'].includes(info.type);

function say(item: AnyItem, field: string, info: FieldInfo, format: Format): string {
  const text = format.text(item[field], info, field);
  const size = info.of ? item[info.of] : undefined;
  const whole = typeof size === 'number' && size > 0 ? `${text} of ${format.text(size, info, field)}` : text;
  const label = labelOf(field, info);
  const name = /^[A-Z]{2}/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1);
  if (info.type === 'time') return `${name.replace(/ at$/, '')} ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
  if (info.type === 'flag') return item[field] ? name : '';
  return isMeasured(info) && !(info.type === 'rate' || info.type === 'temperature') ? `${name} ${whole}` : whole;
}
export function briefOf(item: AnyItem, format: Format, most = 2): string {
  const kind = kindOf(item.kind);
  if (!kind) return '';
  const state = kind.state ? kind.fields[kind.state]?.states?.[String(item[kind.state])]?.label : undefined;
  const facts = kind.facts ?? [];
  const sizes = new Set(facts.flatMap((field) => kind.fields[field]?.of ?? []));
  const said = facts.flatMap((field) => {
    const info = kind.fields[field];
    return info && !sizes.has(field) && !unsaid.has(info.type) && isFact(item[field], info)
      ? [say(item, field, info, format)]
      : [];
  });
  const first = typeof item.problem === 'string' && item.problem ? item.problem : state;
  const line = [first, ...said.filter(Boolean).slice(0, most)]
    .filter((part): part is string => Boolean(part))
    .join(', ');
  return line ? line.charAt(0).toUpperCase() + line.slice(1) : kind.name;
}
