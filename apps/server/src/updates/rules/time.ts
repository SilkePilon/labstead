import { DAY, HOUR, MINUTE } from '../clock.ts';

const formats = new Map<string, Intl.DateTimeFormat>();
const formatOf = (zone: string) => {
  const known = formats.get(zone);
  if (known) return known;
  const make = (timeZone: string) =>
    new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  let format: Intl.DateTimeFormat;
  try {
    format = make(zone);
  } catch {
    format = make('UTC');
  }
  formats.set(zone, format);
  return format;
};

export const minuteOfDay = (time: number, zone: string) => {
  const [hour = 0, minute = 0] = formatOf(zone).format(time).split(':').map(Number);
  return hour * 60 + minute;
};
const minutesOf = (clock: string) => {
  const [hour = 0, minute = 0] = clock.split(':').map(Number);
  return hour * 60 + minute;
};
export const nextHour = (time: number) => Math.ceil((time + 1) / HOUR) * HOUR;

export const nextAt = (time: number, clock: string, zone: string) => {
  const wanted = minutesOf(clock);
  const start = Math.ceil(time / MINUTE) * MINUTE;
  const ahead = (wanted - minuteOfDay(start, zone) + 1440) % 1440;
  const guess = start + ahead * MINUTE;
  const off = ((wanted - minuteOfDay(guess, zone) + 2160) % 1440) - 720;
  const fixed = guess + off * MINUTE;
  return fixed >= time ? fixed : fixed + DAY;
};

export interface Window {
  from: string;
  to: string;
}
export const inWindow = (time: number, { from, to }: Window, zone: string) => {
  const now = minuteOfDay(time, zone);
  const [start, end] = [minutesOf(from), minutesOf(to)];
  return start <= end ? now >= start && now < end : now >= start || now < end;
};
export const nextSlot = (time: number, window: Window | null, zone: string) => {
  if (!window) return nextHour(time);
  return inWindow(time, window, zone) ? time : nextAt(time, window.from, zone);
};
