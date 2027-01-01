const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const shortcuts: Record<string, string> = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
};
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;

function readField(text: string, low: number, high: number, names: string[] = []): Set<number> | undefined {
  const values = new Set<number>();
  const number = (part: string) => {
    const named = names.indexOf(part.toLowerCase().slice(0, 3));
    return named >= 0 && /[a-z]/i.test(part) ? named + (names === months ? 1 : 0) : Number(part);
  };
  for (const part of text.split(',')) {
    const [range = '', stepText] = part.split('/');
    const step = stepText === undefined ? 1 : Number(stepText);
    const [first = '', last] = range.split('-');
    const open = range === '*' || range === '?';
    const from = open ? low : number(first);
    const to = open ? high : last !== undefined ? number(last) : stepText === undefined ? from : high;
    if (![from, to, step].every(Number.isInteger) || step < 1 || from < low || to > high) return undefined;
    for (let value = from; value <= to; value += step) values.add(value);
  }
  return values;
}

export interface Rule {
  minutes: Set<number>;
  hours: Set<number>;
  days: Set<number>;
  months: Set<number>;
  weekdays: Set<number>;
  eitherDay: boolean;
}

export function readRule(text: string): Rule | undefined {
  const plain = (shortcuts[text.trim()] ?? text).replace(/^(CRON_)?TZ=\S+\s+/, '').trim();
  const [minute = '', hour = '', day = '', month = '', weekday = '', more] = plain.split(/\s+/);
  if (weekday === '' || more !== undefined) return undefined;
  const minutes = readField(minute, 0, 59);
  const hours = readField(hour, 0, 23);
  const monthDays = readField(day, 1, 31);
  const inMonths = readField(month, 1, 12, months);
  const weekdays = readField(weekday, 0, 7, days);
  if (!minutes || !hours || !monthDays || !inMonths || !weekdays) return undefined;
  if (weekdays.has(7)) weekdays.add(0);
  return {
    minutes,
    hours,
    days: monthDays,
    months: inMonths,
    weekdays,
    eitherDay: !/^[*?]/.test(day) && !/^[*?]/.test(weekday),
  };
}

const dayFits = (rule: Rule, date: Date) => {
  const inMonth = rule.days.has(date.getUTCDate());
  const inWeek = rule.weekdays.has(date.getUTCDay());
  return rule.months.has(date.getUTCMonth() + 1) && (rule.eitherDay ? inMonth || inWeek : inMonth && inWeek);
};

export function nextRun(rule: Rule, after: number): number | undefined {
  const start = Math.floor(after / MINUTE) * MINUTE + MINUTE;
  for (let day = Math.floor(start / DAY) * DAY; day < start + 1470 * DAY; day += DAY) {
    if (!dayFits(rule, new Date(day))) continue;
    for (const hour of [...rule.hours].sort((a, b) => a - b))
      for (const minute of [...rule.minutes].sort((a, b) => a - b)) {
        const time = day + (hour * 60 + minute) * MINUTE;
        if (time >= start) return time;
      }
  }
  return undefined;
}

export function everyOf(rule: Rule, now: number): number | undefined {
  const times: number[] = [];
  let at: number | undefined = now;
  for (let turn = 0; turn < 26 && at !== undefined; turn++) {
    at = nextRun(rule, at);
    if (at !== undefined) times.push(at);
  }
  const gaps = new Set(times.slice(1).map((time, index) => time - times[index]!));
  return gaps.size === 1 ? [...gaps][0] : undefined;
}

const HOUR = 3_600_000;
const fits = (rule: Rule, time: number) => {
  const date = new Date(time);
  return dayFits(rule, date) && rule.hours.has(date.getUTCHours()) && rule.minutes.has(date.getUTCMinutes());
};

export function offsetOf(
  rule: Rule,
  zone: string | undefined,
  lastAt: number | undefined,
  here: number,
): number | undefined {
  const utc = zone === undefined || /^(Etc\/)?(UTC|GMT)$/i.test(zone);
  if (lastAt === undefined) return utc ? 0 : undefined;
  const likely = utc ? [0, here] : [here, 0];
  const others = Array.from({ length: 53 }, (_, index) => index * (HOUR / 2) - 12 * HOUR);
  return [...likely, ...others].find((offset) => fits(rule, lastAt + offset));
}
