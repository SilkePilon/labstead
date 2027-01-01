import type { FieldInfo } from '@labstead/sdk';

const numbers: ReadonlySet<FieldInfo['type']> = new Set([
  'number',
  'count',
  'percent',
  'bytes',
  'rate',
  'duration',
  'temperature',
  'power',
  'energy',
  'money',
]);
export type Value = string | number | boolean | string[] | null;
export const asText = (value: unknown) =>
  Array.isArray(value) ? value.join(', ') : value == null ? '' : String(value);

export function readText(text: string, { type, min, max, label, optional }: FieldInfo): Value {
  const clean = text.trim();
  if (type === 'texts' || type === 'addresses' || type === 'choices')
    return clean
      .split(',')
      .map((one) => one.trim())
      .filter(Boolean);
  if (!numbers.has(type)) return clean;
  if (!clean && optional) return null;
  const value = Number(clean.replace(',', '.'));
  const name = label ?? 'This field';
  if (!clean || Number.isNaN(value)) throw new Error(`${name} needs a number`);
  if (min !== undefined && value < min) throw new Error(`${name} starts at ${min}`);
  if (max !== undefined && value > max) throw new Error(`${name} ends at ${max}`);
  return value;
}
