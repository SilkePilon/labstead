import { expect, test } from 'vitest';
import { bench, failure, neverUntil, pause } from './setup.ts';

test('a hundred calls run through each other', async () => {
  const { open } = bench(async ({ args }) => {
    await pause(Math.random() * 20);
    return (args[0] as number) * 2;
  });
  const box = await open(
    `export default { async run(n) { let sum = 0; for (let i = 0; i < 5; i++) sum += await __host('double', [n]); return sum } }`,
  );
  const numbers = Array.from({ length: 100 }, (_, index) => index);
  expect(await Promise.all(numbers.map((n) => box.call(['run'], [n])))).toEqual(numbers.map((n) => n * 10));
  expect(box.usage()).toMatchObject({ calls: 100 });
  expect(box.usage().memoryBytes).toBeGreaterThan(1e6);
  expect(box.usage().busyMs).toBeGreaterThan(0);
});

test('a call carries its scope to the host and not into the box', async () => {
  const { open, calls } = bench(async () => 1);
  const box = await open(
    `export default { async run() { const call = __call(); await __host('a'); await call.host('b', [1]); return Object.keys(call) } }`,
  );
  expect(await box.call(['run'], [], { scope: { user: 'alex' } })).toEqual(['signal', 'host']);
  expect(calls).toMatchObject([
    { plugin: 'demo', box: box.id, scope: { user: 'alex' }, name: 'a', args: [] },
    { scope: { user: 'alex' }, name: 'b', args: [1] },
  ]);
});

test('a captured call keeps its own scope while others run', async () => {
  const { open, calls } = bench(async () => pause(5).then(() => null));
  const box = await open(`let shared; export default { async run(n) {
    const call = __call();
    shared ??= __host('login');
    await shared;
    await call.host('work', [n]);
  } }`);
  await Promise.all([1, 2, 3].map((n) => box.call(['run'], [n], { scope: n })));
  const work = calls.filter((call) => call.name === 'work');
  expect(work.map((call) => [call.scope, call.args[0]])).toEqual([1, 2, 3].map((n) => [n, n]));
});

test('a timeout rejects, aborts the host and closes timers, others go on', async () => {
  let aborted = 0;
  const { open, calls } = bench(({ signal, name }) => {
    if (name === 'late') return Promise.resolve(null);
    signal.addEventListener('abort', () => aborted++);
    return neverUntil(signal);
  });
  const box = await open(`let ticks = 0; let signalled = 0; export default {
    async slow() {
      __call().signal.addEventListener('abort', () => signalled++);
      const tick = () => { ticks++; setTimeout(tick, 5) }; tick();
      try { await __host('wait') } catch (error) { await __host('late') }
      return 'too late';
    },
    async other() { await new Promise((resolve) => setTimeout(resolve, 120)); return 'fine' },
    state: () => ({ ticks, signalled }),
  }`);
  const other = box.call(['other'], []);
  expect(await failure(box.call(['slow'], [], { timeoutMs: 50 }))).toMatchObject({ code: 'BOX_TIMEOUT' });
  const before = (await box.call(['state'], [])) as { ticks: number };
  expect(await other).toBe('fine');
  expect(await box.call(['state'], [])).toEqual({ ticks: before.ticks, signalled: 1 });
  expect(aborted).toBe(1);
  expect(calls.map((call) => call.name)).toEqual(['wait']);
});

test('the caller can abort', async () => {
  const { open } = bench(({ signal }) => neverUntil(signal));
  const box = await open(`export default { run: () => __host('wait') }`);
  const controller = new AbortController();
  const call = failure(box.call(['run'], [], { signal: controller.signal }));
  await pause(20);
  controller.abort(new Error('closed the page'));
  expect(await call).toMatchObject({ code: 'BOX_ABORTED', cause: { message: 'closed the page' } });
  await expect(box.call(['run'], [], { signal: controller.signal })).rejects.toThrow('closed the page');
});

test('a plugin can abort one host call', async () => {
  let aborted = 0;
  const { open } = bench(({ signal }) => {
    signal.addEventListener('abort', () => aborted++);
    return neverUntil(signal);
  });
  const box = await open(`export default { async run() {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new Error('enough')), 5);
    return __host('wait', [], { signal: controller.signal }).catch((error) => error.message);
  } }`);
  expect(await box.call(['run'], [])).toBe('enough');
  expect(aborted).toBe(1);
});

test('nothing outlives its call', async () => {
  let aborted = 0;
  const { open, calls } = bench(({ signal }) => {
    signal.addEventListener('abort', () => aborted++);
    return neverUntil(signal);
  });
  const box = await open(`let late = 0; export default {
    run() { __host('floating').catch(() => {}); setTimeout(() => { late++; __host('later') }, 5); return 1 },
    state: () => late,
  }`);
  expect(await box.call(['run'], [])).toBe(1);
  await pause(30);
  expect(await box.call(['state'], [])).toBe(0);
  expect(aborted).toBe(1);
  expect(calls).toHaveLength(1);
});

test('closing rejects what runs, aborts the host and refuses new calls', async () => {
  let aborted = 0;
  const { open, calls } = bench(({ signal }) => {
    signal.addEventListener('abort', () => aborted++);
    return neverUntil(signal);
  });
  const box = await open(`export default { run() { setTimeout(() => __host('after'), 20); return __host('wait') } }`);
  const call = failure(box.call(['run'], []));
  await expect.poll(() => calls.length, { interval: 1, timeout: 5000 }).toBe(1);
  box.close();
  box.close();
  expect(await call).toMatchObject({ code: 'BOX_CLOSED' });
  expect(await failure(box.call(['run'], []))).toMatchObject({ code: 'BOX_CLOSED' });
  await pause(40);
  expect(aborted).toBe(1);
  expect(calls).toHaveLength(1);
});

test('wrong limits are refused', async () => {
  await expect(bench().open('export default {}', { limits: { memoryMb: 9999 } })).rejects.toThrow('memoryMb');
});
