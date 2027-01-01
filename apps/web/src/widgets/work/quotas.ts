import { useMemo } from 'react';
import { DAY, type Format, HOUR } from '../../format';
import { useItems, useSettings } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { lowerFirst } from '../machines/words';
import { useSources } from '../source';

export type Quota = ItemOf<'quota'>;
const NEAR = 80;
export function useQuotas() {
  const limit = useSettings()?.limits.quota ?? NEAR;
  const { items, state } = useItems('quota');
  const sources = useSources(items);
  const list = useMemo(() => [...items].sort((a, b) => b.used - a.used || a.name.localeCompare(b.name)), [items]);
  return { list, near: list.filter(({ used }) => used >= limit).length, limit, state, sources };
}
export const resetText = ({ resetsAt }: Quota, format: Format) => {
  if (resetsAt === undefined) return undefined;
  const due = format.due(resetsAt);
  return `Resets ${/^(In |Tonight|Tomorrow|Now)/.test(due) ? lowerFirst(due) : due}`;
};
export const periodText = ({ period }: Quota) =>
  period === undefined
    ? undefined
    : period < 2 * DAY
      ? period >= DAY - HOUR
        ? 'Daily'
        : `${Math.round(period / HOUR)}-hour`
      : period >= 6.5 * DAY && period <= 7.5 * DAY
        ? 'Weekly'
        : period >= 27 * DAY && period <= 32 * DAY
          ? 'Monthly'
          : `${Math.round(period / DAY)}-day`;
