import { DAY, type Format, HOUR, MINUTE } from '../format';

export const shortSpan = (ms: number) =>
  ms < 90 * MINUTE
    ? `${Math.max(1, Math.round(ms / MINUTE))} min`
    : ms < 2 * DAY
      ? `${Math.round(ms / HOUR)} h`
      : `${Math.round(ms / DAY)} d`;
export const clockSpan = (ms: number) => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
};
export const speedOf = (format: Format, bytes: number): [value: string, unit: string] => {
  const [value, unit] = format.parts.speed(bytes);
  return [Number(value) >= 10 ? String(Math.round(Number(value))) : value, unit];
};
export const speedText = (format: Format, bytes: number) => speedOf(format, bytes).join(' ');
export const startOf = (format: Format, time: number) => {
  const day = format.dayKey(time);
  let first = Math.floor(time / HOUR) * HOUR;
  while (format.dayKey(first - 1) === day) first -= HOUR;
  return first;
};

const ROOM = 124;
const LARGEST = 44;
export const fitOf = (value: string | number, unit: string) => {
  const size = Math.floor(ROOM / (String(value).length * 0.5 + unit.length * 0.24 + 0.1));
  return size < LARGEST ? size : undefined;
};
