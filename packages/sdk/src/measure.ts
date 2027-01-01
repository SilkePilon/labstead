import type { FieldInfo } from './fields.ts';

export interface Units {
  temperature: 'celsius' | 'fahrenheit';
  currency: string;
  energyPrice: number;
}
export interface Amount {
  value: string;
  unit: string;
}
export const plainUnits: Units = { temperature: 'celsius', currency: '€', energyPrice: 0 };

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
const MONTH = 30.4 * DAY;
const YEAR = 365 * DAY;

const digits = (value: number, most = 1) => {
  const size = Math.abs(value);
  const places = size >= 100 || Number.isInteger(value) ? 0 : size >= 10 ? Math.min(1, most) : most;
  return String(Number(value.toFixed(places)));
};
const grouped = (value: number) => Math.round(value).toLocaleString('en-US');

const steps = (value: number, size: number, names: readonly string[]): Amount => {
  let at = 0;
  let left = Math.abs(value);
  while (left >= size && at < names.length - 1) {
    left /= size;
    at++;
  }
  return { value: `${value < 0 ? '-' : ''}${digits(left)}`, unit: names[at]! };
};
const binary = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
const decimal = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];

const time = (ms: number): Amount => {
  const size = Math.abs(ms);
  const as = (part: number, unit: string, most = 0) => ({ value: digits(ms / part, most), unit });
  if (size < SECOND) return as(1, 'ms');
  if (size < 2 * MINUTE) return as(SECOND, 's', size < 10 * SECOND ? 1 : 0);
  if (size < 2 * HOUR) return as(MINUTE, 'min');
  if (size < 2 * DAY) return as(HOUR, 'hours');
  if (size < 2 * YEAR) return as(DAY, 'days');
  return as(YEAR, 'years', 1);
};

export const isMemory = (name: string) => /memory/i.test(name);

export function measure(value: number, field: Pick<FieldInfo, 'type' | 'unit'>, name = '', units = plainUnits): Amount {
  switch (field.type) {
    case 'bytes':
      return isMemory(name) ? steps(value, 1024, binary) : steps(value, 1000, decimal);
    case 'rate': {
      const { value: text, unit } = steps(value, 1000, decimal);
      return { value: text, unit: `${unit}/s` };
    }
    case 'percent':
      return { value: digits(value, Math.abs(value) < 1 ? 1 : 0), unit: '%' };
    case 'temperature':
      return units.temperature === 'fahrenheit'
        ? { value: String(Math.round(value * 1.8 + 32)), unit: '°F' }
        : { value: String(Math.round(value)), unit: '°C' };
    case 'power':
      return Math.abs(value) >= 10_000
        ? { value: digits(value / 1000), unit: 'kW' }
        : { value: digits(value), unit: 'W' };
    case 'energy':
      return { value: digits(value), unit: 'kWh' };
    case 'money':
      return { value: `${units.currency}${value.toFixed(2)}`, unit: '' };
    case 'duration':
      return time(value);
    case 'count':
      return { value: grouped(value), unit: field.unit ?? '' };
    default:
      if (field.unit === 'cores') return { value: digits(value * 100), unit: '% of a core' };
      return { value: Math.abs(value) >= 1000 ? grouped(value) : digits(value, 2), unit: field.unit ?? '' };
  }
}
export const say = ({ value, unit }: Amount) => (unit ? `${value}${/^[%°]/.test(unit) ? '' : ' '}${unit}` : value);

const spans = new Map(
  Object.entries({
    ms: 1,
    s: SECOND,
    sec: SECOND,
    second: SECOND,
    m: MINUTE,
    min: MINUTE,
    minute: MINUTE,
    h: HOUR,
    hour: HOUR,
    d: DAY,
    day: DAY,
    w: 7 * DAY,
    week: 7 * DAY,
    mo: MONTH,
    month: MONTH,
    y: YEAR,
    year: YEAR,
  }),
);
export function spanOf(text: string): number | undefined {
  const [, count, word = ''] = /^(\d+(?:\.\d+)?)\s*([a-z]+)$/i.exec(text.trim()) ?? [];
  const unit = word.toLowerCase();
  const size = spans.get(unit) ?? spans.get(unit.replace(/s$/, ''));
  return count === undefined || size === undefined ? undefined : Number(count) * size;
}

const powers = { k: 1, m: 2, g: 3, t: 4, p: 5 } as const;
function bytesOf(count: number, unit: string, rate: boolean): number | undefined {
  const [, power, two, bits] = /^([kmgtp]?)(i?)(b|bit)?$/i.exec(unit.replace(/(\/s|ps)$/i, '')) ?? [];
  if (power === undefined) return undefined;
  const scale = power ? (two ? 1024 : 1000) ** powers[power.toLowerCase() as keyof typeof powers] : 1;
  return (count * scale) / (rate && bits?.toLowerCase() === 'bit' ? 8 : 1);
}

export interface Parsed {
  value: number;
  share?: boolean;
}
export function parseAmount(text: string, field: Pick<FieldInfo, 'type' | 'unit' | 'of'>): Parsed | undefined {
  const [, number, rest = ''] = /^(-?[\d,]*\.?\d+)\s*(.*)$/.exec(text.trim()) ?? [];
  if (number === undefined) return undefined;
  const count = Number(number.replaceAll(',', ''));
  const unit = rest.trim();
  if (!Number.isFinite(count)) return undefined;
  if (unit === '%' && field.unit === 'cores') return { value: count / 100 };
  if (unit === '%' && field.of) return { value: count, share: true };
  const plain = (value: number | undefined): Parsed | undefined => (value === undefined ? undefined : { value });
  switch (field.type) {
    case 'bytes':
    case 'rate':
      return plain(bytesOf(count, unit, field.type === 'rate'));
    case 'duration':
    case 'time':
      return plain(unit ? spanOf(`${count}${unit}`) : count);
    case 'temperature':
      if (/^°?f/i.test(unit)) return { value: (count - 32) / 1.8 };
      return /^(°?c.*)?$/i.test(unit) ? { value: count } : undefined;
    case 'power':
      return /^(k?w|watts?)?$/i.test(unit) ? { value: /^k/i.test(unit) ? count * 1000 : count } : undefined;
    default:
      return !unit || unit === '%' || unit.toLowerCase() === field.unit?.toLowerCase() || /^[a-z ]+$/i.test(unit)
        ? { value: count }
        : undefined;
  }
}
