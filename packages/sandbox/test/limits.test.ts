import { describe, expect, test } from 'vitest';
import type { Box } from '../src/index.ts';
import { bench, failure, pause } from './setup.ts';

const CODE = `
const keep = [];
export default {
  ok: () => 'ok',
  loop() { for (;;) {} },
  async lateLoop() { await null; for (;;) {} },
  caughtLoop() { for (;;) { try { for (;;) {} } catch {} finally { continue } } },
  async chain() { for (;;) await null },
  async stubborn() { for (;;) { try { await __host('x') } catch {} } },
  recursion() { const again = () => again() + 1; return again() },
  async caughtRecursion() { const again = () => { try { again() } catch { again() } }; again() },
  json() { return JSON.parse('['.repeat(1e6)) },
  memory() { for (;;) keep.push({ a: [1, 2, 3] }) },
  async caughtMemory() { await null; try { for (;;) keep.push({ a: [1] }) } catch { return 'caught' } },
  text() { let text = 'x'; for (;;) text += text },
  repeat() { return 'x'.repeat(2 ** 29).length },
  buffer() { return new Uint8Array(2 ** 30).length },
  slowText() { let text = ''; for (;;) text += 'abcdefgh'.repeat(1000) },
  regex() { return /^(a+)+$/.test('a'.repeat(60) + 'b') },
  timers() { const again = () => setTimeout(again, 0); again(); return new Promise(() => {}) },
};`;

const LIMITS = { memoryMb: 16, sliceMs: 60 };

async function pair(sliceMs = LIMITS.sliceMs) {
  const { open } = bench(async () => null);
  const neighbour = await open('let n = 0; export default { count: () => ++n }');
  await neighbour.call(['count'], []);
  return { bad: await open(CODE, { limits: { ...LIMITS, sliceMs } }), neighbour, open };
}

const neighbourLives = async (neighbour: Box) => expect(await neighbour.call(['count'], [])).toBe(2);

describe('the call fails and the box goes on', () => {
  test.each([
    ['loop', 'BOX_SLICE'],
    ['lateLoop', 'BOX_SLICE'],
    ['caughtLoop', 'BOX_SLICE'],
    ['caughtRecursion', 'BOX_SLICE'],
    ['regex', 'BOX_SLICE'],
    ['timers', 'BOX_TIMEOUT'],
  ])('%s', async (name, code) => {
    const { bad, neighbour } = await pair();
    expect(await failure(bad.call([name], [], { timeoutMs: 1000 }))).toMatchObject({ code });
    expect(await bad.call(['ok'], [])).toBe('ok');
    expect(bad.dead).toBeUndefined();
    await neighbourLives(neighbour);
  });
});

describe('the box dies and can be opened again', () => {
  test.each([
    ['recursion', 'BOX_STACK'],
    ['json', 'BOX_STACK'],
    ['memory', 'BOX_MEMORY'],
    ['caughtMemory', 'BOX_MEMORY'],
    ['text', 'BOX_MEMORY'],
    ['repeat', 'BOX_MEMORY'],
    ['buffer', 'BOX_MEMORY'],
    ['slowText', 'BOX_MEMORY'],
  ])('%s', async (name, code) => {
    const { bad, neighbour, open } = await pair(3000);
    const error = await failure(bad.call([name], []));
    expect(error).toMatchObject({ code });
    await expect.poll(() => bad.dead).toMatchObject({ code });
    expect(await failure(bad.call(['ok'], []))).toMatchObject({ code });
    await neighbourLives(neighbour);
    const again = await open(CODE, { limits: LIMITS });
    expect(await again.call(['ok'], [])).toBe('ok');
  });
});

test.each([
  ['chain', 'BOX_SLICE', 5000],
  ['stubborn', 'BOX_TIMEOUT', 100],
])('an endless promise loop stops for good: %s', async (name, code, timeoutMs) => {
  const { bad, neighbour } = await pair();
  expect(await failure(bad.call([name], [], { timeoutMs }))).toMatchObject({ code });
  await pause(300);
  const { busyMs } = bad.usage();
  await pause(100);
  expect(bad.usage().busyMs).toBe(busyMs);
  if (bad.dead) expect(bad.dead).toMatchObject({ code: 'BOX_RUNAWAY' });
  else expect(await bad.call(['ok'], [])).toBe('ok');
  await neighbourLives(neighbour);
});

test('death is reported once and ends the other calls of that box', async () => {
  const deaths: string[] = [];
  const { open } = bench(async () => null, {
    onDead: (box, error) => deaths.push(`${box.plugin} ${(error as { code?: string }).code}`),
  });
  const box = await open(
    `export default { wait: () => new Promise((resolve) => setTimeout(resolve, 5000)), eat() { const all = []; for (;;) all.push({}) } }`,
    { limits: { ...LIMITS, sliceMs: 3000 } },
  );
  const waiting = failure(box.call(['wait'], []));
  await failure(box.call(['eat'], []));
  expect(await waiting).toMatchObject({ code: 'BOX_MEMORY' });
  await pause(20);
  expect(deaths).toEqual(['demo BOX_MEMORY']);
});

test('a flood of host calls, messages, timers and lines is cut off', async () => {
  const { open, calls, logs } = bench(async () => pause(30).then(() => 1));
  const box = await open(`export default {
    async hosts() { const all = await Promise.allSettled(Array.from({ length: 2000 }, () => __host('x')));
      return [all.filter((one) => one.status === 'fulfilled').length, all.find((one) => one.reason)?.reason.code] },
    timers() { try { for (;;) setTimeout(() => {}, 1000) } catch (error) { return error.code } },
    lines() { for (let i = 0; i < 5000; i++) console.log(i) },
    large: () => __host('x', ['x'.repeat(5 * 2 ** 20)]).catch((error) => error.code),
    answer: () => 'x'.repeat(5 * 2 ** 20),
    async *chunk() { yield 'x'.repeat(5 * 2 ** 20) },
  }`);
  expect(await box.call(['hosts'], [])).toEqual([256, 'BOX_LIMIT']);
  expect(calls).toHaveLength(256);
  expect(await box.call(['timers'], [])).toBe('BOX_LIMIT');
  await box.call(['lines'], []);
  expect(logs.length).toBeLessThan(120);
  expect(await box.call(['large'], [])).toBe('BOX_LIMIT');
  expect(await failure(box.call(['answer'], []))).toMatchObject({ code: 'BOX_LIMIT' });
  const stream = (await box.call(['chunk'], [])) as AsyncIterable<unknown>;
  expect(await failure(stream[Symbol.asyncIterator]().next())).toMatchObject({ code: 'BOX_LIMIT' });
});

test('an answer that does not fit is an error, not a death', async () => {
  const { open } = bench(async () => 'x'.repeat(12 * 2 ** 20));
  const box = await open(`export default { run: () => __host('big').catch((error) => error.code) }`, {
    limits: LIMITS,
  });
  expect(await box.call(['run'], [])).toBe('BOX_LIMIT');
});
