import type { Past } from '@labstead/protocol';
import type { Format } from '../format/format';

export const DAYS = 30;
interface PastDay {
  good: number;
  bad: number;
}
export function daysOf(list: readonly Past[], format: Format): PastDay[] {
  const days = Array.from({ length: DAYS }, () => ({ good: 0, bad: 0 }));
  for (const { endedAt, state, problem } of list) {
    const day = days[DAYS - 1 + format.daysFrom(endedAt)];
    if (day) day[state === 'failed' || (state === 'rolledBack' && problem) ? 'bad' : 'good']++;
  }
  return days;
}
