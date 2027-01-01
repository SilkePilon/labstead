import type { AccountKind } from '@labstead/protocol';
import type { Permission, Rule } from '@labstead/sdk';
import { abilities, isLocked, type Level, levels, marksFor } from './abilities';

export type Marks = Partial<Record<Permission, Rule>>;
export interface Seat {
  level: string;
  marks: Marks;
  apps: string[] | null;
}
export interface Seen extends Seat {
  id: string;
  kind: AccountKind;
  rank: Level | undefined;
  ruleOf: (id: Permission) => Rule;
  changed: number;
  fixed: string;
}
const baseOf = (kind: AccountKind, level: Level | undefined, id: Permission): Rule => {
  if (!level) return 'allow';
  if (isLocked(kind, id)) return 'block';
  return level.allow.includes(id) ? 'allow' : level.ask?.includes(id) ? 'ask' : 'block';
};
export function see(id: string, kind: AccountKind, seat: Seat, fixed = ''): Seen {
  const owner = seat.level === 'owner';
  const rank = owner ? undefined : levels[kind].find((one) => one.id === seat.level);
  const ruleOf = (one: Permission): Rule =>
    isLocked(kind, one) ? 'block' : (seat.marks[one] ?? baseOf(kind, rank, one));
  const changed = owner ? 0 : abilities.filter((one) => ruleOf(one.id) !== baseOf(kind, rank, one.id)).length;
  return { ...seat, id, kind, rank, ruleOf, changed, fixed };
}
export function withRule({ kind, rank, ruleOf }: Seen, id: Permission, next: Rule): Pick<Seat, 'marks'> | null {
  if (!rank || isLocked(kind, id) || !marksFor[kind].includes(next)) return null;
  const marks: Marks = {};
  for (const one of abilities) {
    const rule = one.id === id ? next : ruleOf(one.id);
    if (rule !== baseOf(kind, rank, one.id)) marks[one.id] = rule;
  }
  return { marks };
}
