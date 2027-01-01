export interface FilterCall {
  args: unknown[];
  pairs: Map<string, unknown>;
}
type Filter = (value: unknown, call: FilterCall) => unknown;

const SECOND = 1000;
const sizes: Record<string, number> = {
  k: 1e3,
  m: 1e6,
  g: 1e9,
  t: 1e12,
  p: 1e15,
  ki: 2 ** 10,
  mi: 2 ** 20,
  gi: 2 ** 30,
  ti: 2 ** 40,
  pi: 2 ** 50,
};

export const asNumber = (value: unknown): number | undefined => {
  if (typeof value === 'boolean') return value ? 1 : 0;
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value.trim()) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : undefined;
};
const asText = (value: unknown) =>
  value === undefined || value === null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
const asList = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  return value !== null && typeof value === 'object' ? Object.values(value) : [];
};

const math =
  (work: (value: number, by: number) => number, fallback = 1): Filter =>
  (value, { args }) => {
    const [number, by] = [asNumber(value), args.length > 0 ? asNumber(args[0]) : fallback];
    const result = number === undefined || by === undefined ? undefined : work(number, by);
    return Number.isFinite(result) ? result : undefined;
  };
const onText =
  (work: (text: string, ...args: string[]) => unknown): Filter =>
  (value, { args }) =>
    value === undefined || value === null ? undefined : work(asText(value), ...args.map(asText));
const numbers = (value: unknown) =>
  asList(value)
    .map(asNumber)
    .filter((number) => number !== undefined);

function readBytes(text: string): number | undefined {
  const [, amount, unit = ''] = /^\s*([\d.]+)\s*([kmgtp]i?)?b?(?:\/s)?\s*$/i.exec(text) ?? [];
  const number = asNumber(amount);
  return number === undefined ? undefined : Math.round(number * (unit === '' ? 1 : sizes[unit.toLowerCase()]!));
}

export function readTime(value: unknown): number | undefined {
  const number = asNumber(value);
  if (number !== undefined)
    return number > 1e14
      ? Math.round(number / 1000)
      : number > 1e11
        ? number
        : number > 0
          ? number * SECOND
          : undefined;
  const time = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  return Number.isNaN(time) || time <= 0 ? undefined : time;
}

export const filters: Record<string, Filter> = {
  times: math((value, by) => value * by),
  divide: math((value, by) => value / by),
  plus: math((value, by) => value + by),
  minus: math((value, by) => value - by),
  round: math((value, digits) => Math.round(value * 10 ** digits) / 10 ** digits, 0),
  percent: math((value, of) => (value / of) * 100),
  number: (value) => asNumber(value),
  text: (value) => (value === undefined || value === null ? undefined : asText(value)),
  lower: onText((text) => text.toLowerCase()),
  upper: onText((text) => text.toUpperCase()),
  trim: onText((text) => text.trim()),
  before: onText((text, mark = ' ') => (text.includes(mark) ? text.slice(0, text.indexOf(mark)) : text)),
  after: onText((text, mark = ' ') => (text.includes(mark) ? text.slice(text.indexOf(mark) + mark.length) : text)),
  replace: onText((text, from = '', to = '') => (from === '' ? text : text.replaceAll(from, to))),
  split: onText((text, mark = ',') =>
    text
      .split(mark)
      .map((part) => part.trim())
      .filter((part) => part !== ''),
  ),
  join: (value, { args }) =>
    asList(value)
      .map(asText)
      .join(args.length > 0 ? asText(args[0]) : ', '),
  first: (value) => asList(value)[0],
  last: (value) => asList(value).at(-1),
  count: (value) => (typeof value === 'string' ? value.length : asList(value).length),
  sum: (value) => numbers(value).reduce((total, number) => total + number, 0),
  highest: (value) =>
    numbers(value).reduce<number | undefined>(
      (top, number) => (top === undefined || number > top ? number : top),
      undefined,
    ),
  lowest: (value) =>
    numbers(value).reduce<number | undefined>(
      (low, number) => (low === undefined || number < low ? number : low),
      undefined,
    ),
  seconds: math((value) => value * SECOND),
  minutes: math((value) => value * 60 * SECOND),
  hours: math((value) => value * 3600 * SECOND),
  days: math((value) => value * 86_400 * SECOND),
  time: (value) => readTime(value),
  bytes: onText(readBytes),
  not: (value) => !value,
  is: (value, { args }) => args.some((arg) => arg === value || asText(arg) === asText(value)),
  has: (value, { args }) =>
    typeof value === 'string' ? value.includes(asText(args[0])) : asList(value).includes(args[0]),
  default: (value, { args }) => (value === undefined || value === null || value === '' ? args[0] : value),
  map: (value, { pairs }) => {
    const key = asText(value);
    return pairs.has(key) ? pairs.get(key) : pairs.get('else');
  },
};
