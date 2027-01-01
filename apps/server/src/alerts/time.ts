export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const WEEK = 7 * DAY;

const units: Record<string, number> = { s: SECOND, m: MINUTE, h: HOUR, d: DAY };
export const lengthOf = (text: string | undefined) => {
  const [, amount, unit] = /^(\d+)([smhd])$/.exec(text ?? '') ?? [];
  return amount ? Number(amount) * units[unit!]! : 0;
};

const minutesOf = (clock: string) => {
  const [hours = 0, minutes = 0] = clock.split(':').map(Number);
  return hours * 60 + minutes;
};
export const isQuiet = (quiet: { from: string; to: string } | null, now: number, timeZone: string) => {
  if (!quiet) return false;
  const text = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now);
  const [at, from, to] = [text, quiet.from, quiet.to].map(minutesOf) as [number, number, number];
  return from <= to ? at >= from && at < to : at >= from || at < to;
};
