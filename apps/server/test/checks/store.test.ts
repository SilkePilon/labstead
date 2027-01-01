import { mkdtempSync, rmSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createChecks } from '../../src/checks/index.ts';
import type { Target } from '../../src/checks/probe.ts';
import type { Sample } from '../../src/core.ts';
import { createItems } from '../../src/items/index.ts';
import { fakeCore } from '../fake-core.ts';

const MINUTE = 60_000;
beforeEach(() => vi.useFakeTimers({ now: Date.UTC(2026, 10, 3, 12) }));
afterEach(() => vi.useRealTimers());

it('works with the real item store, with one sample per check and the same id after a restart', async () => {
  const folder = mkdtempSync('/tmp/labstead-checks-');
  const samples: Sample[] = [];
  const open = async () => {
    const core = fakeCore(`${folder}/a.db`);
    core.plugins.connection = (id) =>
      id === 'docker' ? ({ id, plugin: 'docker', state: 'connected' } as never) : undefined;
    core.items = createItems(core);
    core.bus.on('samples', ({ list }) => samples.push(...list));
    const checks = createChecks(core, {
      probe: async ({ way, host }: Target) => ({ ok: way === 'http' || host === '1.1.1.1', time: 5, status: 200 }),
      certificate: async () => null,
    });
    checks.module.start!(core);
    const apps = ['Jellyfin', 'Immich'].map((name, i) => ({
      id: `c${i}`,
      name,
      state: 'running',
      addresses: [`10.0.0.${i + 5}:80`],
    }));
    core.items.apply({
      plugin: 'docker',
      connection: 'docker',
      collector: 'apps',
      details: false,
      items: { app: apps },
    });
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    return { core, checks };
  };
  const first = await open();
  const ids = first.core.items.all('check').map(({ id, app }) => [id, app]);
  expect(ids.sort()).toEqual([
    ['immich', 'immich'],
    ['jellyfin', 'jellyfin'],
  ]);
  const ups = samples.filter(({ kind, id, field }) => kind === 'check' && id === 'jellyfin' && field === 'up');
  expect(ups.length).toBeGreaterThanOrEqual(4);
  expect(ups.length).toBeLessThanOrEqual(6);
  expect(first.core.items.one('internet', 'internet')).toMatchObject({ state: 'online', latency: 5 });
  first.checks.module.stop!(first.core);
  first.core.db.close();
  const second = await open();
  expect(
    second.core.items
      .all('check')
      .map(({ id, app }) => [id, app])
      .sort(),
  ).toEqual(ids);
  rmSync(folder, { recursive: true });
});
