import { DAY, HOUR, MINUTE } from '../../format';

const many = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
export const spanText = (ms: number) => {
  const days = ms / DAY;
  if (days < 1) return 'less than a day';
  if (days < 14) return many(Math.round(days), 'day');
  if (days < 70) return many(Math.round(days / 7), 'week');
  if (days < 350) return many(Math.round(days / 30.4), 'month');
  return days > 3650 ? 'more than 10 years' : many(Math.max(1, Math.round(days / 365)), 'year');
};
export const fullText = (ms: number | undefined) =>
  ms === undefined ? undefined : ms <= 0 ? 'Full' : `Full in ${spanText(ms)}`;

const units: [ms: number, name: string, one: string][] = [
  [7 * DAY, 'week', 'Weekly'],
  [DAY, 'day', 'Daily'],
  [HOUR, 'hour', 'Hourly'],
  [MINUTE, 'minute', 'Every minute'],
];
const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const presets: Record<string, string> = {
  '@hourly': 'Hourly',
  '@daily': 'Daily',
  '@midnight': 'Daily',
  '@weekly': 'Weekly',
  '@monthly': 'Monthly',
  '@yearly': 'Yearly',
  '@annually': 'Yearly',
};
const isNumber = (part: string) => /^\d+$/.test(part);
export function cronText(rule: string) {
  const text = rule.trim();
  const preset = presets[text.toLowerCase()];
  if (preset) return preset;
  const [minute = '', hour = '', date = '', month = '', day = '', ...rest] = text.split(/\s+/);
  if (rest.length || !day || month !== '*') return text;
  const stepOf = (part: string) => Number(/^\*\/(\d+)$/.exec(part)?.[1] ?? 0);
  const everyDay = date === '*' && (day === '*' || day === '?');
  if (everyDay && hour === '*')
    return minute === '*'
      ? 'Every minute'
      : stepOf(minute)
        ? `Every ${many(stepOf(minute), 'minute')}`
        : isNumber(minute)
          ? 'Hourly'
          : text;
  if (!isNumber(minute)) return text;
  if (everyDay && stepOf(hour)) return `Every ${many(stepOf(hour), 'hour')}`;
  if (!isNumber(hour)) return text;
  if (everyDay) return 'Daily';
  if (date === '*' && days[Number(day)]) return `Weekly on ${days[Number(day)]}`;
  return isNumber(date) && day === '*' ? 'Monthly' : text;
}
export function everyText(every: number | undefined, schedule?: string) {
  if (every === undefined || every <= 0) return schedule && cronText(schedule);
  if (every >= 28 * DAY && every <= 31 * DAY) return 'Monthly';
  const [size, name, one] = units.find(([ms]) => every >= ms && every % ms < ms * 0.01) ?? units.at(-1)!;
  const count = Math.round(every / size);
  return count <= 1 ? one : `Every ${count} ${name}s`;
}
export const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
export const upperFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
