export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export interface Tier {
  table: 'series_fine' | 'series_middle' | 'series_coarse';
  step: number;
  slots: number;
  span: number;
  days: number;
}
const tier = (table: Tier['table'], step: number, slots: number, days: number): Tier => ({
  table,
  step,
  slots,
  span: step * slots,
  days,
});
export const fine = tier('series_fine', 30 * SECOND, 240, 2);
export const middle = tier('series_middle', 5 * MINUTE, 288, 90);
export const coarse = tier('series_coarse', HOUR, 720, 730);

export const PEAK_SLOTS = middle.step / fine.step;
export const LONGEST_KEEP = coarse.days;

const SERIES_ROOM = 2 ** 24;
export const keyOf = (block: number, series: number) => block * SERIES_ROOM + series;
export const slotAt = (time: number) => Math.floor(time / fine.step);
export const blockAt = (time: number, { span }: Tier) => Math.floor(time / span);
