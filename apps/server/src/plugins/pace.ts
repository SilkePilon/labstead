import { HOUR, MINUTE, SECOND } from './time.ts';

const LONGEST_WAIT = 5 * MINUTE;
const RESOLUTION = 30 * SECOND;
const SLOW_RUN = 1000;
const BUSY_RUN = 40;
const LEAST = 5 * SECOND;

export interface Cost {
  wall: number;
  busy: number;
}

export function intervalOf(every: number, fastest: number, chosen: number | null, own: number | null): number {
  if (own !== null) return Math.max(LEAST, own);
  if (chosen === null) return every;
  const wanted = chosen * SECOND;
  return every === fastest ? wanted : Math.max(every, wanted);
}

export function unseenInterval(interval: number, { wall, busy }: Cost): number {
  const calm = Math.max(interval, RESOLUTION);
  const expensive = wall > SLOW_RUN || busy > BUSY_RUN;
  return expensive && calm < LONGEST_WAIT ? Math.min(LONGEST_WAIT, calm * 4) : calm;
}

export const retryAfter = (failures: number, interval: number): number => {
  const first = Math.min(Math.max(interval, 10 * SECOND), MINUTE);
  const wait = first * 2 ** Math.min(failures - 1, 10);
  return Math.min(wait, Math.max(LONGEST_WAIT, Math.min(interval, HOUR)));
};
export const reconnectAfter = (failures: number): number =>
  Math.min(LONGEST_WAIT, 5 * SECOND * 2 ** Math.min(failures - 1, 10));
export const knockAfter = (failures: number): number =>
  Math.min(30 * MINUTE, 5 * MINUTE * 2 ** Math.min(failures - 1, 5));
