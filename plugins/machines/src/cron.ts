const names: Record<string, string> = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
};
const words = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MINUTE = 60_000;
const DAY = 86_400_000;

function numbersOf(text: string, low: number, high: number, known: string[] = [], from = 0): Set<number> | undefined {
  const found = new Set<number>();
  const numberOf = (part: string) => {
    const at = known.indexOf(part.toLowerCase().slice(0, 3));
    return at >= 0 ? at + from : Number(part);
  };
  for (const piece of text.split(',')) {
    const [range = '', step = '1'] = piece.split('/');
    const [first = '', last] = range === '*' ? [`${low}`, `${high}`] : range.split('-');
    const start = numberOf(first);
    const end = last === undefined ? (piece.includes('/') ? high : start) : numberOf(last);
    const by = Number(step);
    if (![start, end, by].every(Number.isInteger) || by < 1 || start < low || end > high) return undefined;
    for (let at = start; at <= end; at += by) found.add(at);
  }
  return found;
}

export function nextRun(rule: string, after: number, offsetMinutes: number): number | undefined {
  const [minute = '', hour = '', date = '', month = '', day = ''] = (names[rule] ?? rule).split(/\s+/);
  const minutes = numbersOf(minute, 0, 59);
  const hours = numbersOf(hour, 0, 23);
  const dates = numbersOf(date, 1, 31);
  const months = numbersOf(month, 1, 12, words, 1);
  const weekdays = numbersOf(day, 0, 7, days);
  if (!minutes || !hours || !dates || !months || !weekdays) return undefined;
  if (weekdays.has(7)) weekdays.add(0);
  const shift = offsetMinutes * MINUTE;
  const local = after + shift;
  const today = Math.floor(local / DAY) * DAY;
  for (let at = today; at < today + 1500 * DAY; at += DAY) {
    const now = new Date(at);
    if (!months.has(now.getUTCMonth() + 1)) continue;
    const byDate = dates.has(now.getUTCDate());
    const byDay = weekdays.has(now.getUTCDay());
    if (date.startsWith('*') || day.startsWith('*') ? !(byDate && byDay) : !(byDate || byDay)) continue;
    for (const h of [...hours].sort((a, b) => a - b))
      for (const m of [...minutes].sort((a, b) => a - b)) {
        const time = at + (h * 60 + m) * MINUTE;
        if (time > local) return time - shift;
      }
  }
  return undefined;
}
