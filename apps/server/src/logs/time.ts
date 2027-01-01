const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const iso = /(\d{4})[-/](\d\d)[-/](\d\d)[T ](\d\d):(\d\d):(\d\d)(?:[.,](\d{1,9}))?\s?(Z|[+-]\d\d:?\d\d)?/;
const common = /(\d\d)\/([A-Z][a-z]{2})\/(\d{4}):(\d\d):(\d\d):(\d\d) ([+-]\d{4})/;
const syslog = /^(?:<\d+>)?([A-Z][a-z]{2})\s{1,2}(\d{1,2}) (\d\d):(\d\d):(\d\d)/;
const redis = /^\d+:[A-Z] (\d\d) ([A-Z][a-z]{2}) (\d{4}) (\d\d):(\d\d):(\d\d)(?:\.(\d{3}))?/;
const kube = /^[IWEF](\d\d)(\d\d) (\d\d):(\d\d):(\d\d)(?:\.(\d{1,9}))?/;
const SOON = 60_000;
const YEAR = 365 * 86_400_000;

const formats = new Map<string, Intl.DateTimeFormat>();
const offsetOf = (time: number, timeZone: string) => {
  let format = formats.get(timeZone);
  if (!format) {
    const numbers = { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' } as const;
    formats.set(timeZone, (format = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', ...numbers })));
  }
  const parts = Object.fromEntries(format.formatToParts(time).map(({ type, value }) => [type, Number(value)]));
  return (
    Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!) - Math.floor(time / 60_000) * 60_000
  );
};
let kept = { hour: Number.NaN, zone: '', offset: 0 };
const local = (time: number, zone: string, now: number) => {
  const hour = Math.floor(time / 3_600_000);
  if (kept.hour !== hour || kept.zone !== zone) kept = { hour, zone, offset: offsetOf(time, zone) };
  const shifted = time - kept.offset;
  return shifted > now + SOON || (kept.offset < 0 && time <= now + SOON && time > now - 5 * SOON) ? time : shifted;
};
const shift = (zone: string) => {
  if (zone === 'Z') return 0;
  const [, sign, hours, minutes] = /([+-])(\d\d):?(\d\d)/.exec(zone)!;
  return (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) * 60_000;
};
const fraction = (digits: string | undefined) => (digits ? Number(digits.slice(0, 3).padEnd(3, '0')) : 0);
const sane = (time: number, now: number) =>
  Number.isFinite(time) && time > now - 20 * YEAR && time < now + YEAR ? time : undefined;

export const timeOfValue = (value: unknown, zone: string, now = Date.now()): number | undefined => {
  const number =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d{9,19}(\.\d+)?$/.test(value)
        ? Number(value)
        : undefined;
  if (number !== undefined)
    return sane(
      number < 1e11 ? number * 1000 : number < 1e14 ? number : number < 1e17 ? number / 1000 : number / 1e6,
      now,
    );
  return typeof value === 'string' ? timeOfText(value, zone, now) : undefined;
};
export const timeOfText = (text: string, zone: string, now = Date.now()): number | undefined => {
  const head = text.slice(0, 200);
  const full = iso.exec(head);
  if (full && full.index < 80) {
    const [, year, month, day, hour, minute, second, part, offset] = full;
    const time = Date.UTC(+year!, +month! - 1, +day!, +hour!, +minute!, +second!, fraction(part));
    return sane(offset ? time - shift(offset) : local(time, zone, now), now);
  }
  const web = common.exec(head);
  if (web) {
    const [, day, month, year, hour, minute, second, offset] = web;
    return sane(
      Date.UTC(+year!, months.indexOf(month!.toLowerCase()), +day!, +hour!, +minute!, +second!) - shift(offset!),
      now,
    );
  }
  const store = redis.exec(head);
  if (store) {
    const [, day, month, year, hour, minute, second, part] = store;
    return sane(
      local(
        Date.UTC(+year!, months.indexOf(month!.toLowerCase()), +day!, +hour!, +minute!, +second!, fraction(part)),
        zone,
        now,
      ),
      now,
    );
  }
  const old = syslog.exec(head);
  const short = old ?? kube.exec(head);
  if (!short) return undefined;
  const month = old ? months.indexOf(short[1]!.toLowerCase()) : Number(short[1]) - 1;
  const at = (year: number) =>
    local(
      Date.UTC(year, month, +short[2]!, +short[3]!, +short[4]!, +short[5]!, old ? 0 : fraction(short[6])),
      zone,
      now,
    );
  const year = new Date(now).getUTCFullYear();
  const time = at(year);
  return month < 0 ? undefined : sane(time > now + 86_400_000 ? at(year - 1) : time, now);
};
