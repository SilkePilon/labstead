import { standardKinds } from '@labstead/sdk';
import { expect, test } from 'vitest';
import { byId, open } from './open.ts';

test.each(['home', 'cluster'] as const)('%s works in the box and all items fit', async (home) => {
  await using plugin = await open(home);
  expect((await plugin.test()).about).toMatch(/^\d+ apps on \d machines$/);
  const items = await plugin.collect();
  expect(Object.keys(items).sort()).toEqual(Object.keys(standardKinds).sort());
  expect(plugin.stage.usage.busyMs).toBeLessThan(2000);
});

test('has every usual action, except moving virtual machines', async () => {
  await using plugin = await open('home');
  const known = new Set(plugin.stage.built.manifest.actions.map(({ id, on }) => `${on}.${id}`));
  const usual = Object.values(standardKinds).flatMap((kind) =>
    Object.keys((kind as { actions?: object }).actions ?? {}).map((id) => `${kind.id}.${id}`),
  );
  expect(usual.filter((id) => !known.has(id))).toEqual(['machine.move']);
});

test('an app stops, starts and restarts, and says so in its logs and events', async () => {
  await using plugin = await open('home');
  await plugin.collect();
  await plugin.act('stop', 'app:mealie');
  expect(byId((await plugin.collect()).app, 'mealie')).toMatchObject({ state: 'stopped', cpu: 0, memory: 0 });
  await plugin.act('start', 'app:mealie');
  await plugin.act('restart', 'part:mealie/mealie');
  const after = await plugin.collect();
  expect(byId(after.app!, 'mealie').state).toBe('running');
  expect(after.event!.slice(0, 3).map(({ name }) => name)).toContain('Mealie restarted');
  const lines = await plugin.lines('app', 'mealie', { lines: 50 });
  expect(lines.some(({ text }) => text === 'Mealie is ready on port 9925')).toBe(true);
});

test('changes survive a restart of the box and go away with a reset', async () => {
  const keep: Record<string, never> = {};
  await using first = await open('home', keep);
  await first.collect();
  await first.act('set', 'kitchen', { on: true, level: 40 });
  await first.act('approve', (await first.collect()).request![0]!.id);
  expect(byId((await first.collect()).light!, 'kitchen')).toMatchObject({ on: true, level: 40 });
  const marks = await first.stage.keptValue('marks');
  await using second = await open('home', { marks });
  const items = await second.collect();
  expect(byId(items.light!, 'kitchen')).toMatchObject({ on: true, level: 40 });
  expect(items.request![0].state).toBe('approved');
  await second.act('reset');
  expect((await second.collect()).request![0].state).toBe('pending');
});

test('pausing ad blocking ends by itself', async () => {
  await using plugin = await open('home');
  await plugin.collect();
  await plugin.act('pause', 'adblock:adblock', { time: 300_000 });
  const [paused] = (await plugin.collect()).adblock!;
  expect(paused.state).toBe('stopped');
  expect(paused.pausedUntil - Date.now()).toBeGreaterThan(290_000);
  await plugin.act('resume', 'adblock:adblock');
  expect((await plugin.collect()).adblock![0].state).toBe('running');
  await expect(plugin.act('blockDomain', 'adblock', { domain: 'not a domain' })).rejects.toThrow('is not a domain');
});

test('a job can be retried and switched off', async () => {
  await using plugin = await open('home');
  expect(byId((await plugin.collect()).job!, 'maps')).toMatchObject({
    state: 'failed',
    problem: 'Server did not answer',
  });
  await plugin.act('run', 'job:maps');
  await plugin.act('disable', 'job:maps');
  const job = byId((await plugin.collect()).job!, 'maps');
  expect(job).toMatchObject({ state: 'succeeded', enabled: false });
  expect(job.nextAt).toBeUndefined();
});
