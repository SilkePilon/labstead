import type { AccountKind } from '@labstead/protocol';
import { type Permission, permissions, type Rule } from '@labstead/sdk';

interface Level {
  allow: readonly Permission[];
  ask?: readonly Permission[];
}
const see = ['status', 'logs'] as const;
const daily = ['pages', 'devices', 'requests', 'alerts', 'jobs', 'propose'] as const;
const operate = ['restart', 'updates', 'install', 'change'] as const;
const heavy = ['machines', 'plugins'] as const;
const last = ['delete', 'shell', 'secrets'] as const;

export const levels: Record<AccountKind, Record<string, Level>> = {
  user: {
    guest: { allow: ['status'] },
    member: { allow: ['status', 'pages', 'devices', 'requests', 'alerts', 'jobs', 'restart'] },
    admin: { allow: permissions },
  },
  assistant: {
    read: { allow: see },
    ask: { allow: [...see, 'pages', 'propose'], ask: ['devices', 'requests', 'alerts', 'jobs', ...operate, ...heavy] },
    full: { allow: [...see, ...daily, ...operate, ...heavy], ask: last },
  },
  agent: {
    read: { allow: see },
    propose: { allow: [...see, 'pages', 'propose'] },
    full: { allow: [...see, ...daily, ...operate, 'machines'] },
  },
};
export const OWNER = 'owner';
export const firstLevel: Record<AccountKind, string> = { user: 'guest', assistant: 'ask', agent: 'read' };
export const choices: Record<AccountKind, readonly Rule[]> = {
  user: ['allow', 'block'],
  assistant: ['allow', 'ask', 'block'],
  agent: ['allow', 'block'],
};
export const locked = (kind: AccountKind, permission: Permission) => permission === 'access' && kind !== 'user';

export const ruleOfLevel = (kind: AccountKind, level: string, permission: Permission): Rule => {
  if (kind === 'user' && level === OWNER) return 'allow';
  if (locked(kind, permission)) return 'block';
  const rules = Object.hasOwn(levels[kind], level) ? levels[kind][level]! : undefined;
  return rules?.allow.includes(permission) ? 'allow' : rules?.ask?.includes(permission) ? 'ask' : 'block';
};

export type Marks = Partial<Record<Permission, Rule>>;
export const canOf = (kind: AccountKind, level: string, marks: Marks): Record<Permission, Rule> =>
  Object.fromEntries(
    permissions.map((permission) => {
      const base = ruleOfLevel(kind, level, permission);
      const mark = marks[permission];
      const fixed = level === OWNER || locked(kind, permission) || !mark || !choices[kind].includes(mark);
      return [permission, fixed ? base : mark];
    }),
  ) as Record<Permission, Rule>;

export const exceptionsOf = (kind: AccountKind, level: string, marks: Marks): Marks =>
  Object.fromEntries(
    Object.entries(canOf(kind, level, marks)).filter(
      ([permission, rule]) => rule !== ruleOfLevel(kind, level, permission as Permission),
    ),
  );

const order: readonly Rule[] = ['block', 'ask', 'allow'];
export const stricter = (one: Rule, other: Rule): Rule => order[Math.min(order.indexOf(one), order.indexOf(other))]!;
