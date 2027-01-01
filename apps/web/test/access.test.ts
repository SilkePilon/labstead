import { permissions, type Rule } from '@labstead/sdk';
import { describe, expect, it } from 'vitest';
import { choices, ruleOfLevel, levels as rules } from '../../server/src/access/levels.ts';
import { abilities, levels, marksFor } from '../src/access/abilities';
import { see, withRule } from '../src/access/seat';
import { makeFormat } from '../src/format/format';
import { limitRows, optionsFor } from '../src/settings/limits';

const kinds = ['user', 'assistant', 'agent'] as const;
const seat = (level: string, marks: Record<string, Rule> = {}) => ({ level, marks, apps: null });

describe('levels', () => {
  it('allow the same as the server', () => {
    for (const kind of kinds) {
      expect(levels[kind].map(({ id }) => id)).toEqual(Object.keys(rules[kind]));
      expect(marksFor[kind]).toEqual(choices[kind]);
      for (const { id } of levels[kind])
        for (const permission of permissions)
          expect([kind, id, permission, see('a', kind, seat(id)).ruleOf(permission)]).toEqual([
            ...[kind, id, permission],
            ruleOfLevel(kind, id, permission),
          ]);
    }
  });
  it('name every permission', () => expect(abilities.map(({ id }) => id)).toEqual([...permissions]));
  it('give the owner everything', () => {
    const seen = see('a', 'user', seat('owner'));
    expect(permissions.every((one) => seen.ruleOf(one) === 'allow')).toBe(true);
    expect(seen.changed).toBe(0);
  });
});

describe('exceptions', () => {
  it('are counted and left out when they equal the level', () => {
    const seen = see('a', 'user', seat('member', { jobs: 'block' }));
    expect(seen.changed).toBe(1);
    expect(withRule(seen, 'logs', 'allow')).toEqual({ marks: { jobs: 'block', logs: 'allow' } });
    expect(withRule(seen, 'jobs', 'allow')).toEqual({ marks: {} });
  });
  it('can not be made where the server refuses them', () => {
    expect(withRule(see('a', 'agent', seat('full')), 'access', 'allow')).toBeNull();
    expect(withRule(see('a', 'user', seat('guest')), 'jobs', 'ask')).toBeNull();
    expect(withRule(see('a', 'user', seat('owner')), 'jobs', 'block')).toBeNull();
  });
});

describe('limits', () => {
  const units = {
    temperature: 'fahrenheit',
    clock: 24,
    currency: '€',
    energyPrice: 0.26,
    timeZone: 'UTC',
  } as const;
  const format = makeFormat(units, () => 0);
  const row = (id: string) => limitRows.find((one) => one.id === id)!;
  it('show an own value between the others, and can be off', () =>
    expect(optionsFor(row('disk'), 80, format).map(([value]) => value)).toEqual(['75', '80', '85', '95', 'off']));
  it('follow the chosen unit', () => expect(optionsFor(row('heat'), 80, format)[1]).toEqual(['80', '176°F']));
});
