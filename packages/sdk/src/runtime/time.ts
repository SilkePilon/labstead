import { HostError } from './errors.ts';

const units: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };

export function milliseconds(time: string | number): number {
  if (typeof time === 'number' && time >= 0) return time;
  const [, amount, unit] = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d)$/.exec(`${time}`) ?? [];
  if (!amount || !unit) throw new HostError('input', `${time} is not a time such as 10s`);
  return Number(amount) * units[unit]!;
}
