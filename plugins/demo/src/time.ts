export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const FIRST_DAY = Date.UTC(2027, 0, 1) - HOUR;

let zone = HOUR;
export const shiftClock = (hours: number) => {
  zone = HOUR * (1 + hours);
};
export const dayOf = (time: number) => Math.floor((time + zone) / DAY);
export const startOfDay = (day: number) => day * DAY - zone;
export const hourOf = (time: number) => ((((time + zone) % DAY) + DAY) % DAY) / HOUR;
export const weekdayOf = (time: number) => (dayOf(time) + 4) % 7;

const pad = (value: number) => String(value).padStart(2, '0');
export function clockText(time: number): string {
  const local = new Date(time + zone);
  return `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}:${pad(local.getUTCSeconds())}`;
}

const AGE = 240;
export const age = (time: number) => {
  const days = (time - FIRST_DAY) / DAY + AGE / 2;
  return (((days % AGE) + AGE) % AGE) - AGE / 2;
};
