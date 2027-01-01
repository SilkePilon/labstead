const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const QUARTER = 15 * 60_000;

let ahead: number | undefined;

export function offsetOf(text: string, now: number): number | undefined {
  const [, month, day, hour, minute, second, year] =
    /^\w{3} (\w{3}) +(\d+) (\d+):(\d+):(\d+) (\d{4})/.exec(text.trim()) ?? [];
  if (!month || !year) return undefined;
  const shown = Date.UTC(
    Number(year),
    months.indexOf(month),
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
  );
  return Math.round((shown - now) / QUARTER) * QUARTER;
}

export const learnClock = (text: string) => {
  ahead = offsetOf(text, Date.now()) ?? ahead;
};

export function timeOf(text: string | undefined): number | undefined {
  const [, year, month, day, hour, minute, second = '0'] =
    /^(\d{4})[-/](\d\d)[-/](\d\d) (\d\d):(\d\d)(?::(\d\d))?/.exec(text ?? '') ?? [];
  if (!year || ahead === undefined) return undefined;
  return Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second)) - ahead;
}
