import type { Settings } from '@labstead/protocol';
import type { FieldInfo, Item, Kind } from '@labstead/sdk';
import { share } from '@labstead/sdk';
import { DAY, HOUR, MINUTE, SECOND, WEEK } from './time.ts';

const rounded = (value: number) =>
  Math.abs(value) >= 100 || Number.isInteger(value) ? Math.round(value) : Math.round(value * 10) / 10;
const sized = (value: number) => {
  const names = ['B', 'kB', 'MB', 'GB', 'TB', 'PB'];
  const step = Math.min(names.length - 1, Math.max(0, Math.floor(Math.log10(Math.max(1, Math.abs(value))) / 3)));
  return `${rounded(value / 1000 ** step)} ${names[step]}`;
};
export const durationText = (time: number) => {
  const [amount, name] =
    time >= 3 * WEEK
      ? [time / WEEK, 'week']
      : time >= DAY
        ? [Math.floor(time / DAY), 'day']
        : time >= HOUR
          ? [time / HOUR, 'hour']
          : time >= MINUTE
            ? [time / MINUTE, 'minute']
            : [time / SECOND, 'second'];
  const whole = Math.max(1, Math.round(amount as number));
  return `${whole} ${name}${whole === 1 ? '' : 's'}`;
};
const heat = (value: number, { temperature }: Settings['units']) =>
  temperature === 'celsius' ? `${Math.round(value)} °C` : `${Math.round(value * 1.8 + 32)} °F`;

export const valueText = (
  field: FieldInfo,
  value: unknown,
  item: Record<string, unknown>,
  units: Settings['units'],
): string => {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value === 'string') return field.states?.[value]?.label ?? field.choices?.[value] ?? value;
  if (Array.isArray(value))
    return value.every((one) => typeof one === 'string') ? value.join(', ') : String(value.length);
  if (typeof value !== 'number') return typeof value === 'boolean' ? (value ? 'Yes' : 'No') : '';
  if (field.of) {
    const part = share(value, item[field.of] as number | undefined);
    if (part !== undefined) return `${Math.round(part)}%`;
  }
  switch (field.type) {
    case 'percent':
      return `${Math.round(value)}%`;
    case 'bytes':
      return sized(value);
    case 'rate':
      return `${sized(value)}/s`;
    case 'duration':
      return value < SECOND ? `${Math.round(value)} ms` : durationText(value);
    case 'temperature':
      return heat(value, units);
    case 'power':
      return `${rounded(value)} W`;
    case 'energy':
      return `${rounded(value)} kWh`;
    case 'money':
      return `${units.currency}${value.toFixed(2)}`;
    case 'time':
      return durationText(Math.abs(value - Date.now()));
    default:
      return field.unit ? `${rounded(value)} ${field.unit}` : String(rounded(value));
  }
};

const withoutTwice = (template: string, name: string) => {
  const [, word] = /^(\p{L}+) \{name\}/u.exec(template) ?? [];
  const isSaid = word !== undefined && name.toLowerCase().split(/\s+/).includes(word.toLowerCase());
  return isSaid ? template.slice(word.length + 1) : template;
};

export const fill = (
  template: string | undefined,
  kind: Kind,
  item: Item,
  units: Settings['units'],
  own: Record<string, string> = {},
) => {
  if (!template) return undefined;
  const record = item as unknown as Record<string, unknown>;
  let empty = false;
  const text = withoutTwice(template, item.name).replace(/\{(\w+)\}/g, (_, name: string) => {
    const field = kind.fields[name];
    const value = own[name] ?? (field ? valueText(field, record[name], record, units) : String(record[name] ?? ''));
    if (!value) empty = true;
    return value;
  });
  return empty ? undefined : text;
};

export const listed = (names: string[]) => {
  const shown = names.length > 4 ? names.slice(0, 3) : names;
  const rest = names.length - shown.length;
  const all = rest ? [...shown, `${rest} more`] : shown;
  return all.length < 2 ? (all[0] ?? '') : `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`;
};
export const many = (count: number, one: string, more = `${one}s`) => `${count} ${count === 1 ? one : more}`;
