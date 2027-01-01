import { expect, test } from 'vitest';
import { bench, failure, neverUntil } from './setup.ts';

const STUCK = `export default { ok: () => 'ok', run() { const list = []; list.length = 4294967295; list.reverse() } }`;

test('code that ignores the interrupt is stopped and the others start again', async () => {
  const deaths: string[] = [];
  const { open } = bench(({ signal }) => neverUntil(signal), { onDead: (box) => deaths.push(box.plugin) });
  const neighbour = await open(`let n = 0; export default { count: () => ++n, wait: () => __host('wait') }`, {
    plugin: 'neighbour',
  });
  const bad = await open(STUCK, { plugin: 'bad' });
  await neighbour.call(['count'], []);
  const waiting = failure(neighbour.call(['wait'], []));
  const startedAt = performance.now();
  const stuck = failure(bad.call(['run'], [], { timeoutMs: 60_000 }));
  expect(await stuck).toMatchObject({ code: 'BOX_STUCK' });
  expect(performance.now() - startedAt).toBeLessThan(6000);
  expect(await waiting).toMatchObject({ code: 'BOX_RESTARTED' });
  expect(await neighbour.call(['count'], [])).toBe(1);
  expect(neighbour.dead).toBeUndefined();
  expect(deaths).toEqual(['bad']);
  const again = await open(STUCK, { plugin: 'bad' });
  expect(await again.call(['ok'], [])).toBe('ok');
}, 15_000);

test('the main thread stays free while a box is stuck', async () => {
  const { open } = bench();
  const bad = await open(STUCK);
  let longest = 0;
  let at = performance.now();
  const timer = setInterval(() => {
    longest = Math.max(longest, performance.now() - at);
    at = performance.now();
  }, 5);
  await failure(bad.call(['run'], []));
  clearInterval(timer);
  expect(longest).toBeLessThan(500);
}, 15_000);
