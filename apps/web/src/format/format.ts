import type { Settings } from '@labstead/protocol';
import type { FieldInfo } from '@labstead/sdk';
import { measure } from '@labstead/sdk/recipe';

export type Units = Settings['units'];
export type Parts = [value: string, unit: string];
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const trim = (value: number, digits: number) => String(+value.toFixed(digits));
const scaled = (value: number, base: number, names: string[]): Parts => {
  let size = Math.abs(value);
  let at = 0;
  while (size >= base * 0.9995 && at < names.length - 1) {
    size /= base;
    at++;
  }
  const signed = value < 0 ? -size : size;
  return [trim(signed, size >= 100 || at === 0 ? 0 : 1), names[at]!];
};
const plural = (count: number, word: string) => `${count.toLocaleString('en-US')} ${word}${count === 1 ? '' : 's'}`;
const join = ([value, unit]: Parts) =>
  !unit ? value : unit.startsWith('%') || unit.startsWith('°') ? value + unit : `${value} ${unit}`;

const counts = (value: number): Parts => {
  if (Math.abs(value) < 10_000)
    return [trim(value, Number.isInteger(value) ? 0 : 1).replace(/\B(?=(\d{3})+(?!\d))/g, value % 1 ? '' : ','), ''];
  const [short, unit] = scaled(value, 1000, ['', 'k', 'M', 'B']);
  return [short + unit, ''];
};
const long = (ms: number) => {
  const size = Math.abs(ms);
  if (size < 1000) return `${Math.round(size)} ms`;
  if (size < MINUTE) return plural(Math.round(size / 1000), 'second');
  if (size < HOUR) return plural(Math.round(size / MINUTE), 'minute');
  if (size < 2 * DAY) return plural(Math.round(size / HOUR), 'hour');
  return plural(Math.floor(size / DAY), 'day');
};
const before = new Set(['€', '$', '£', '¥']);
const zoneOf = (zone: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return zone;
  } catch {
    return undefined;
  }
};

export function makeFormat(units: Units, now: () => number) {
  const timeZone = zoneOf(units.timeZone);
  const hour12 = units.clock === 12;
  const home = hour12 ? 'en-US' : 'en-GB';
  const shape = (options: Intl.DateTimeFormatOptions, locale = home) => {
    const made = new Intl.DateTimeFormat(locale, { timeZone, ...options });
    return (time: number) => made.format(time);
  };
  const clock = shape(
    hour12 ? { hour: 'numeric', minute: '2-digit', hour12 } : { hour: '2-digit', minute: '2-digit', hour12 },
  );
  const seconds = shape({ hour: '2-digit', minute: '2-digit', second: '2-digit', hour12 });
  const shortDate = shape({ day: 'numeric', month: 'short' });
  const longDate = shape({ day: 'numeric', month: 'long' });
  const fullDate = shape({ day: 'numeric', month: 'short', year: 'numeric' });
  const weekday = shape({ weekday: 'long' });
  const shortWeekday = shape({ weekday: 'short' });
  const dayKey = shape({ year: 'numeric', month: '2-digit', day: '2-digit' }, 'en-CA');
  const hourOf = shape({ hour: '2-digit', hour12: false });

  const daysFrom = (time: number) => Math.round((Date.parse(dayKey(time)) - Date.parse(dayKey(now()))) / DAY);
  const date = (time: number) => (Math.abs(time - now()) > 300 * DAY ? fullDate(time) : shortDate(time));
  const day = (time: number) => {
    const away = daysFrom(time);
    return away === 0 ? 'Today' : away === -1 ? 'Yesterday' : away === 1 ? 'Tomorrow' : date(time);
  };
  const ago = (time: number) => {
    const past = now() - time;
    if (past < 0) return due(time);
    if (past < MINUTE) return 'Just now';
    if (past < HOUR) return `${plural(Math.floor(past / MINUTE), 'minute')} ago`;
    if (past < DAY) return `${plural(Math.floor(past / HOUR), 'hour')} ago`;
    if (past < 60 * DAY) return `${plural(Math.floor(past / DAY), 'day')} ago`;
    return date(time);
  };
  const past = (time: number) => {
    const text = ago(time);
    return text.charAt(0).toLowerCase() + text.slice(1);
  };
  const due = (time: number): string => {
    const left = time - now();
    if (left < -MINUTE) return ago(time);
    if (left < MINUTE) return 'Now';
    if (left < HOUR) return `In ${plural(Math.ceil(left / MINUTE), 'minute')}`;
    const away = daysFrom(time);
    const hour = Number(hourOf(time)) % 24;
    if ((away === 0 && hour >= 18) || (away === 1 && hour < 6)) return 'Tonight';
    if (away === 0) return clock(time);
    if (away === 1) return 'Tomorrow';
    return away < 7 ? weekday(time) : date(time);
  };
  const since = (time: number) =>
    now() - time < DAY && daysFrom(time) === 0
      ? clock(time)
      : now() - time < 7 * DAY
        ? `${shortWeekday(time)} ${clock(time)}`
        : date(time);
  const age = (time: number) => {
    const past = Math.max(0, now() - time);
    return past < MINUTE
      ? 'now'
      : past < HOUR
        ? `${Math.floor(past / MINUTE)}m`
        : past < DAY
          ? `${Math.floor(past / HOUR)}h`
          : `${Math.floor(past / DAY)}d`;
  };
  const at = (time: number, length: number) => {
    if (length <= 2 * HOUR) return clock(time);
    const away = daysFrom(time);
    const name = away === 0 ? 'today' : away === -1 ? 'yesterday' : `${shortWeekday(time)} ${shortDate(time)}`;
    return length <= DAY ? `${clock(time)}, ${name}` : `${shortWeekday(time)} ${shortDate(time)}, ${clock(time)}`;
  };
  const tick = (time: number, length: number) =>
    length <= DAY ? clock(time) : length <= 7 * DAY ? shortWeekday(time) : shortDate(time);

  const fahrenheit = units.temperature === 'fahrenheit';
  const degrees = (celsius: number) => Math.round(fahrenheit ? celsius * 1.8 + 32 : celsius);
  const money = (amount: number, digits = 2) =>
    before.has(units.currency)
      ? units.currency + amount.toFixed(digits)
      : `${amount.toFixed(digits)} ${units.currency}`;

  const own = { temperature: units.temperature, currency: units.currency, energyPrice: units.energyPrice };
  const as =
    (type: FieldInfo['type'], name = '') =>
    (value: number): Parts => {
      const amount = measure(value, { type }, name, own);
      return [amount.value, amount.unit];
    };
  const parts = {
    count: counts,
    percent: as('percent'),
    memory: as('bytes', 'memory'),
    bytes: as('bytes'),
    rate: as('rate'),
    speed: (value: number) => scaled(value * 8, 1000, ['b/s', 'kb/s', 'Mb/s', 'Gb/s']),
    duration: as('duration'),
    temperature: as('temperature'),
    power: as('power'),
    energy: as('energy'),
    money: (value: number): Parts => [money(value), ''],
  };
  const words = Object.fromEntries(
    Object.entries(parts).map(([name, make]) => [name, (value: number) => join(make(value))]),
  ) as Record<keyof typeof parts, (value: number) => string>;

  const field = (value: unknown, info: FieldInfo | undefined, name = ''): Parts => {
    if (value === undefined || value === null || value === '') return ['–', ''];
    if (Array.isArray(value))
      return info?.type === 'choices'
        ? [value.map((id) => info.choices?.[String(id)] ?? String(id)).join(', '), '']
        : info?.type === 'rows' || info?.type === 'points'
          ? [String(value.length), '']
          : [value.join(', '), ''];
    if (typeof value === 'boolean') return [value ? 'Yes' : 'No', ''];
    if (info?.type === 'state') return [info.states?.[String(value)]?.label ?? String(value), ''];
    if (info?.type === 'choice') return [info.choices?.[String(value)] ?? String(value), ''];
    if (typeof value !== 'number') return [String(value), ''];
    if (info?.type === 'time') return [value > now() ? due(value) : ago(value), ''];
    if (!info) return counts(value);
    const amount = measure(value, info, name, own);
    return [amount.value, amount.unit];
  };
  return {
    ...words,
    parts,
    join,
    plural,
    degrees,
    degree: fahrenheit ? '°F' : '°C',
    price: money,
    cost: (kwh: number, digits?: number) => money(kwh * units.energyPrice, digits),
    clock,
    seconds,
    date,
    longDate,
    day,
    dayKey,
    daysFrom,
    weekday,
    ago,
    past,
    age,
    due,
    since,
    at,
    tick,
    lasted: long,
    field,
    text: (value: unknown, info: FieldInfo | undefined, name?: string) => join(field(value, info, name)),
  };
}
export type Format = ReturnType<typeof makeFormat>;
