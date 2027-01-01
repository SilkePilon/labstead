import { expect, it } from 'vitest';
import { demoPast } from '../../src/updates/demo.ts';
import { fakeCore } from '../fake-core.ts';

it('tells the past updates of the demo from its changes', () => {
  const core = fakeCore();
  const change = { type: 'update', app: 'photos', automatic: true, before: '1.0.0', after: '1.1.0' };
  core.put('app', [{ id: 'photos', name: 'Photos', state: 'running' }]);
  core.put('change', [
    { ...change, id: 'old', name: 'Update', at: 1000 },
    { ...change, id: 'new', name: 'Update', at: 9_000_000 },
    { ...change, id: 'own', name: 'Update', at: 9_000_000, automatic: false },
    { ...change, id: 'settings', name: 'Settings', at: 9_000_000, type: 'settings' },
    { ...change, id: 'gone', name: 'Update', at: 9_000_000, app: 'music' },
  ]);
  const all = demoPast(core, Number.POSITIVE_INFINITY, 10);
  expect(all.map(({ id }) => id)).toEqual(['new', 'old']);
  expect(all[0]).toMatchObject({ state: 'installed', target: { name: 'Photos' }, available: '1.1.0' });
  expect(all[0]!.steps.every(({ state }) => state === 'done')).toBe(true);
  expect(demoPast(core, 9_000_000, 10).map(({ id }) => id)).toEqual(['old']);
  expect(demoPast(core, Number.POSITIVE_INFINITY, 1)).toHaveLength(1);
});
