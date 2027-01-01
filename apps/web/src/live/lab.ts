import { labTotals, outermost, share } from '@labstead/sdk';
import type { ItemOf } from './kinds';

export type Machine = ItemOf<'machine'>;
export const totalsOf = (machines: readonly Machine[]) => {
  const totals = labTotals(machines);
  return {
    ...totals,
    memory: share(totals.memoryUsed, totals.memorySize),
    disk: share(totals.diskUsed, totals.diskSize),
  };
};
export { outermost, share };
export const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, undefined, { numeric: true });
export const byAge = <T extends { createdAt?: number; name: string }>(a: T, b: T) =>
  (a.createdAt ?? Number.MAX_SAFE_INTEGER) - (b.createdAt ?? Number.MAX_SAFE_INTEGER) || byName(a, b);
export const whole = (value: number | undefined | null) =>
  value === undefined || value === null ? '–' : `${Math.round(value)}%`;
