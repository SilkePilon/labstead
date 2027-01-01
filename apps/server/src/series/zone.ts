import { HOUR } from './grid.ts';

const formats = new Map<string, Intl.DateTimeFormat>();
const formatOf = (zone: string) => {
  let format = formats.get(zone);
  if (!format) {
    const options: Intl.DateTimeFormatOptions = {
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
    };
    try {
      format = new Intl.DateTimeFormat('en-US', { ...options, timeZone: zone });
    } catch {
      format = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
    }
    formats.set(zone, format);
  }
  return format;
};

export const dayStarts = (from: number, to: number, zone: string) => {
  const format = formatOf(zone);
  const dayOf = (time: number) => format.format(time).split(',')[0];
  const starts: number[] = [];
  let before: string | undefined;
  for (let time = Math.floor(from / HOUR) * HOUR; time < to; time += HOUR) {
    const day = dayOf(time);
    if (day !== before) starts.push(time);
    before = day;
  }
  return starts;
};
