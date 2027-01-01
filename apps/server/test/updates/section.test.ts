import { describe, expect, test, vi } from 'vitest';
import { updatesSection } from '../../src/updates/section.ts';
import { firstRules } from '../../src/updates/store.ts';
import { who } from './home.ts';

describe('updates in homelab.yaml', () => {
  const save = vi.fn();
  const section = updatesSection({ rules: () => firstRules, policies: () => ({ postgres: { pin: true } }), save });
  const line = (...path: (string | number)[]) => path.length;
  test('writes what it can read again without a change', () => {
    const { faults, changes } = section.read(section.write(), line);
    expect([faults, changes]).toEqual([[], []]);
  });
  test('names and applies changes', async () => {
    const found = section.read({ rules: { age: 3 }, exceptions: { immich: { how: 'manual' } } }, line);
    expect(found.changes).toEqual(['Rules for updates', 'Exceptions for updates']);
    await found.apply(who);
    expect(save).toHaveBeenCalledWith({ age: 3 }, { immich: { how: 'manual' } }, who);
  });
  test('points at a mistake', () =>
    expect(section.read({ rules: { age: 2 } }, line).faults).toMatchObject([{ line: 2 }]));
  test('a file without this part changes nothing', () => expect(section.read(undefined, line).changes).toEqual([]));
});
