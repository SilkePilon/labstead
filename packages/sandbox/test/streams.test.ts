import { expect, test } from 'vitest';
import type { Value } from '../src/index.ts';
import { bench, failure, pause } from './setup.ts';

function counter(total: number, options: { failAt?: number; waitMs?: number } = {}) {
  const state = { sent: 0, closed: 0 };
  async function* lines() {
    try {
      for (let index = 0; index < total; index++) {
        if (index === options.failAt) throw Object.assign(new Error('line broke'), { code: 'E_LINE' });
        if (options.waitMs) await pause(options.waitMs);
        state.sent++;
        yield `line ${index}`;
      }
    } finally {
      state.closed++;
    }
  }
  return { state, lines };
}

const collect = async (value: Value) => {
  const chunks: unknown[] = [];
  for await (const chunk of value as AsyncIterable<unknown>) chunks.push(chunk);
  return chunks;
};

test('a host stream arrives complete and in order', async () => {
  const { lines, state } = counter(1000);
  const { open } = bench(async () => ({ status: 200, body: lines() }));
  const box = await open(`export default { async run() {
    const { status, body } = await __host('logs'); const seen = [];
    for await (const line of body) seen.push(line);
    return { status, count: seen.length, last: seen.at(-1) };
  } }`);
  expect(await box.call(['run'], [])).toEqual({ status: 200, count: 1000, last: 'line 999' });
  expect(state.closed).toBe(1);
});

test('a slow plugin holds the host back, and break closes the stream', async () => {
  const { lines, state } = counter(100_000);
  const { open } = bench(async () => lines());
  const box = await open(`export default { async run() {
    let seen = 0;
    for await (const line of await __host('logs')) {
      if (++seen === 3) await new Promise((resolve) => setTimeout(resolve, 50));
      if (seen === 5) break;
    }
    return seen;
  } }`);
  expect(await box.call(['run'], [])).toBe(5);
  await pause(10);
  expect(state.sent).toBeLessThanOrEqual(129);
  expect(state.closed).toBe(1);
});

test('the first line does not wait for the second', async () => {
  const { open } = bench(async () => {
    async function* lines() {
      yield 'now';
      await pause(5000);
      yield 'late';
    }
    return lines();
  });
  const box = await open(
    `export default { async run() { for await (const line of await __host('logs')) return line } }`,
  );
  const startedAt = performance.now();
  expect(await box.call(['run'], [])).toBe('now');
  expect(performance.now() - startedAt).toBeLessThan(1000);
});

test('a host stream that breaks is an error after its last line', async () => {
  const { lines } = counter(10, { failAt: 2 });
  const { open } = bench(async () => lines());
  const box = await open(`export default { async run() {
    const seen = [];
    try { for await (const line of await __host('logs')) seen.push(line) }
    catch (error) { return [...seen, error.message, error.code] }
  } }`);
  expect(await box.call(['run'], [])).toEqual(['line 0', 'line 1', 'line broke', 'E_LINE']);
});

test('a timeout closes the host stream', async () => {
  const { lines, state } = counter(100_000, { waitMs: 2 });
  const { open } = bench(async () => lines());
  const box = await open(`export default { async run() { for await (const line of await __host('logs')); } }`);
  expect(await failure(box.call(['run'], [], { timeoutMs: 60 }))).toMatchObject({ code: 'BOX_TIMEOUT' });
  await pause(20);
  const { sent } = state;
  expect(state.closed).toBe(1);
  await pause(20);
  expect(state.sent).toBe(sent);
});

test('a plugin can return a stream with strings, bytes and objects', async () => {
  const box = await bench().open(`export default { run() {
    async function* parts() { yield 'text'; yield new Uint8Array([1, 2]); yield { a: [new Uint8Array([3])] } }
    return parts();
  } }`);
  expect(await collect(await box.call(['run'], []))).toEqual([
    'text',
    new Uint8Array([1, 2]),
    { a: [new Uint8Array([3])] },
  ]);
});

test('a returned stream is held back, closed early and keeps its call alive', async () => {
  const { open, logs } = bench(async () => pause(1).then(() => 1));
  const box = await open(`let made = 0; let closed = 0; export default {
    async run() {
      async function* lines() { try { for (;;) { await __host('next'); made++; yield made } } finally { closed++ } }
      return { title: 'Logs', lines: lines() };
    },
    state: () => ({ made, closed }),
  }`);
  const answer = (await box.call(['run'], [], { timeoutMs: 500 })) as { title: string; lines: AsyncIterable<number> };
  expect(answer.title).toBe('Logs');
  const seen: number[] = [];
  for await (const line of answer.lines) {
    seen.push(line);
    if (seen.length === 2) await pause(600);
    if (seen.length === 200) break;
  }
  expect(seen).toEqual(Array.from({ length: 200 }, (_, index) => index + 1));
  await pause(20);
  const state = (await box.call(['state'], [])) as { made: number; closed: number };
  expect(state.closed).toBe(1);
  expect(state.made).toBeLessThanOrEqual(200 + 130);
  await pause(20);
  expect(await box.call(['state'], [])).toEqual(state);
  expect(logs).toEqual([]);
});

test('a returned stream passes its error on, and the signal ends it', async () => {
  const box = await bench().open(`export default {
    async *breaks() { yield 1; throw Object.assign(new TypeError('no more'), { code: 'E_END' }) },
    async *waits() { yield 1; await new Promise(() => {}) },
  }`);
  const broken = failure(collect(await box.call(['breaks'], [])));
  expect(await broken).toMatchObject({ name: 'TypeError', message: 'no more', code: 'E_END' });
  const controller = new AbortController();
  const waiting = failure(collect(await box.call(['waits'], [], { signal: controller.signal })));
  await pause(20);
  controller.abort();
  expect(await waiting).toMatchObject({ code: 'BOX_ABORTED' });
});

test('streams go into a box as arguments and out to the host in a call', async () => {
  const { open } = bench(async ({ name, args }) => (name === 'upload' ? (await collect(args[0]!)).length : null));
  const box = await open(`export default { async run(input) {
    async function* doubled() { for await (const line of input) { yield line; yield line } }
    return __host('upload', [doubled()]);
  } }`);
  expect(await box.call(['run'], [counter(20).lines()])).toBe(40);
});

test('a custom iterable also streams, in both directions', async () => {
  const own = {
    [Symbol.asyncIterator]: () => ({
      n: 0,
      next() {
        return Promise.resolve({ done: this.n > 1, value: this.n++ });
      },
    }),
  };
  const { open } = bench(async () => own as AsyncIterable<unknown>);
  const box = await open(`export default { async run() {
    const input = await __host('own');
    return { [Symbol.asyncIterator]: () => input };
  } }`);
  expect(await collect(await box.call(['run'], []))).toEqual([0, 1]);
});

test('closing a box ends its streams', async () => {
  const { lines, state } = counter(100_000, { waitMs: 1 });
  const box = await bench(async () => lines()).open(`export default { run: () => __host('logs') }`);
  const reading = failure(collect(await box.call(['run'], [])));
  await pause(30);
  box.close();
  expect(await reading).toMatchObject({ code: 'BOX_CLOSED' });
  await pause(10);
  expect(state.closed).toBe(1);
});
