import { describe, expect, it } from 'vitest';
import { withHouse } from './house.ts';
import type { Site } from './site.ts';

const LONG = 30_000;
const stateOf = (site: Site, id = 'house') => site.connection(id)?.state;
const run = async (site: Site, action: string) =>
  site.core.tasks.wait((await site.call('actions.run', { action, input: {} })).id);

describe.concurrent('failures', () => {
  it(
    'fails with a clear reason, keeps what it knew and comes back',
    withHouse(async ({ site, service }) => {
      await site.call('plugins.turn', { id: 'wing', on: true });
      await site.until(() => stateOf(site, 'wing') === 'connected');
      await service.close();
      site.core.plugins.refresh('house', { collector: 'apps' });
      await site.until(() => stateOf(site) === 'failed', LONG);
      expect(site.connection('house')?.fault).toMatch(/refused/i);
      expect(site.connection('wing')).toMatchObject({ state: 'failed', fault: 'House one is not connected' });
      expect(site.ids('app')).toEqual(['db', 'web']);
      const restart = { action: 'restart', kind: 'app', id: 'web', input: {} };
      await expect(site.call('actions.run', restart)).rejects.toThrow('House one is not connected');
      await service.open();
      site.core.plugins.refresh('house');
      await site.until(() => stateOf(site) === 'connected' && stateOf(site, 'wing') === 'connected', LONG);
      expect(site.connection('house')?.fault).toBeUndefined();
    }),
    LONG,
  );

  it(
    'is refused when the key no longer works, and does not keep knocking',
    withHouse(async ({ site, service }) => {
      service.house.key = 'changed';
      site.core.plugins.refresh('house', { collector: 'apps' });
      await site.until(() => stateOf(site) === 'refused', LONG);
      const before = service.asked.length;
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(service.asked.length).toBe(before);
    }),
    LONG,
  );

  it(
    'stops a plugin that keeps the processor busy, and starts it again',
    withHouse(async ({ site }) => {
      const ended = await run(site, 'house.hang');
      expect(ended).toMatchObject({ state: 'failed' });
      expect(ended.fault).toMatch(/processor|stop|stuck/);
      await site.until(() => stateOf(site) === 'connected', LONG);
    }),
    LONG,
  );

  it(
    'stops a plugin that eats memory without hurting another one',
    withHouse(async ({ site }) => {
      const counted = () => Number(site.one('stat', 'runs')?.value ?? 0);
      await site.call('plugins.turn', { id: 'clock', on: true });
      await site.until(() => counted() > 0);
      const before = counted();
      expect((await run(site, 'house.eat')).fault).toMatch(/memory|large|processor/);
      await site.until(() => counted() > before);
      await site.until(() => stateOf(site) === 'connected', LONG);
      expect(stateOf(site, 'clock')).toBe('connected');
    }),
    LONG,
  );
});
