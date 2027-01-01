import { useMemo } from 'react';
import { type Format, useFormat, useMinute } from '../../format';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import type { IconName } from '../../ui/icon';
import { useSources } from '../source';

export type Todo = ItemOf<'todo'>;
const icons: Record<Todo['type'], IconName> = {
  task: 'check',
  chore: 'broom',
  shopping: 'note',
  meal: 'kitchen',
  expiry: 'hourglass',
  maintenance: 'settings',
  warranty: 'shield',
  bill: 'coins',
  other: 'check',
};
export const todoIcon = ({ type }: Todo) => icons[type];
export const isLate = ({ state }: Todo) => state === 'overdue';
const byDue = (a: Todo, b: Todo) =>
  Number(isLate(b)) - Number(isLate(a)) ||
  (a.dueAt ?? Number.POSITIVE_INFINITY) - (b.dueAt ?? Number.POSITIVE_INFINITY) ||
  a.name.localeCompare(b.name);
const sorted = (items: readonly Todo[]) => [...items].sort(byDue);

const ends: ReadonlySet<Todo['type']> = new Set(['expiry', 'warranty']);
export const dueText = ({ dueAt, wholeDay, state, type }: Todo, format: Format) => {
  if (dueAt === undefined) return undefined;
  const away = format.daysFrom(dueAt);
  if (ends.has(type) && away < 0) return away === -1 ? 'Yesterday' : `${format.plural(-away, 'day')} ago`;
  if (state === 'overdue' && away < 0) return `${format.plural(-away, 'day')} late`;
  if (!wholeDay && away === 0) return format.clock(dueAt);
  return away > 1 && away < 7 ? format.weekday(dueAt) : format.day(dueAt);
};

export function useTodos() {
  const format = useFormat();
  useMinute();
  const { items, state } = useItems('todo');
  const list = useMemo(() => sorted(items.filter((one) => one.type !== 'meal' && one.state !== 'completed')), [items]);
  const sources = useSources(list);
  const late = list.filter(isLate).length;
  const today = list.filter(
    (one) => !isLate(one) && one.dueAt !== undefined && format.daysFrom(one.dueAt) === 0,
  ).length;
  return { list, late, today, state, sources };
}

export function useMeals() {
  const format = useFormat();
  useMinute();
  const { items, state } = useItems('todo');
  const list = sorted(
    items.filter((one) => one.type === 'meal' && one.dueAt !== undefined && format.daysFrom(one.dueAt) >= 0),
  );
  return { list, state, sources: useSources(list) };
}
