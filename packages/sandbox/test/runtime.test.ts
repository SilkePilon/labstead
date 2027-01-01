import { createHash, createHmac } from 'node:crypto';
import { expect, test } from 'vitest';
import { RawJson } from '../src/index.ts';
import { bench, failure } from './setup.ts';

const run = async (body: string, args: never[] = []) => {
  const box = await bench().open(`export default { run: async (...args) => { ${body} } }`);
  return box.call(['run'], args);
};

test('the manifest keeps data and marks functions', async () => {
  const box = await bench().open(`export default {
    id: 'heater', widgets: [{ title: 'Pool', size: 2, draw() {} }], actions: { 'turn it on': async () => {} }, none: undefined
  }`);
  expect(box.manifest).toEqual({
    id: 'heater',
    widgets: [{ title: 'Pool', size: 2, draw: { $function: true } }],
    actions: { 'turn it on': { $function: true } },
  });
});

test('calls find functions by path and keep their own object', async () => {
  const box = await bench().open(`export default { list: [{ factor: 3, times(n) { return n * this.factor } }] }`);
  expect(await box.call(['list', '0', 'times'], [5])).toBe(15);
});

test('a path that is no function fails with a code', async () => {
  const box = await bench().open(`export default { a: { b: 1 }, run() {} }`);
  for (const path of [
    [],
    ['a'],
    ['a', 'b'],
    ['a', 'toString'],
    ['constructor'],
    ['run', 'call'],
    ['__proto__', 'valueOf'],
  ]) {
    expect(await failure(box.call(path, []))).toMatchObject({ code: 'BOX_NO_FUNCTION' });
  }
});

test('dates, URL, text and base64 work', async () => {
  const value = await run(`
    const url = new URL('/status?x=1&x=2', 'http://nas.home.example:8080');
    url.searchParams.append('q', 'a b');
    return {
      iso: new Date(Date.parse('2027-01-01T10:00:00+01:00')).toISOString(),
      near: Math.abs(Date.now() - new Date().getTime()) < 1000,
      url: url.href, all: url.searchParams.getAll('x'), query: new URLSearchParams({ a: '1' }).toString(),
      text: new TextDecoder().decode(new TextEncoder().encode('héé 🎈')),
      base64: atob(btoa('hello')), intl: typeof Intl,
      clone: structuredClone({ when: new Date(0), set: new Set([1]) }).set.has(1),
    };`);
  expect(value).toEqual({
    iso: '2027-01-01T09:00:00.000Z',
    near: true,
    url: 'http://nas.home.example:8080/status?x=1&x=2&q=a+b',
    all: ['1', '2'],
    query: 'a=1',
    text: 'héé 🎈',
    base64: 'hello',
    intl: 'undefined',
    clone: true,
  });
});

test('random values differ between boxes', async () => {
  const { open } = bench();
  const code = `export default { run: () => ({
    id: crypto.randomUUID(), math: Math.random(), bytes: [...crypto.getRandomValues(new Uint8Array(4))] }) }`;
  const values = (await Promise.all([open(code), open(code)].map(async (box) => (await box).call(['run'], [])))) as {
    id: string;
    math: number;
  }[];
  expect(values[0]!.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(values[0]!.id).not.toBe(values[1]!.id);
  expect(values[0]!.math).not.toBe(values[1]!.math);
  expect(values[0]!.math).toBeGreaterThanOrEqual(0);
  expect(values[0]!.math).toBeLessThan(1);
});

test('hash and hmac match Node', async () => {
  const value = await run(`return ['md5', 'sha1', 'sha256', 'sha512'].map((name) =>
    [crypto.hash(name, 'data'), crypto.hmac(name, 'key', new TextEncoder().encode('data'), 'base64')])`);
  expect(value).toEqual(
    ['md5', 'sha1', 'sha256', 'sha512'].map((name) => [
      createHash(name).update('data').digest('hex'),
      createHmac(name, 'key').update('data').digest('base64'),
    ]),
  );
});

test('timers run in order and can be cleared', async () => {
  const value = await run(`
    const seen = [];
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    setTimeout((word) => seen.push(word), 20, 'late');
    setTimeout(() => seen.push('soon'), 1);
    clearTimeout(setTimeout(() => seen.push('never'), 5));
    await wait(60);
    return seen;`);
  expect(value).toEqual(['soon', 'late']);
});

test('abort signals behave like the web ones', async () => {
  const value = await run(`
    const seen = [];
    const controller = new AbortController();
    const joined = AbortSignal.any([controller.signal, new AbortController().signal]);
    joined.addEventListener('abort', () => seen.push(joined.reason));
    controller.abort('stop');
    controller.abort('again');
    try { controller.signal.throwIfAborted() } catch (error) { seen.push('threw ' + error) }
    try { new AbortSignal() } catch (error) { seen.push(error.name) }
    return [...seen, AbortSignal.abort().reason.name];`);
  expect(value).toEqual(['stop', 'threw stop', 'TypeError', 'AbortError']);
});

test('the console goes to the log', async () => {
  const { open, logs } = bench();
  const box = await open(
    `export default { run() { console.log('a', 1, { b: 2 }); console.warn('w'); console.error(new TypeError('bad')) } }`,
  );
  await box.call(['run'], []);
  expect(logs.slice(0, 2)).toEqual([
    { plugin: 'demo', box: box.id, level: 'info', text: 'a 1 {"b":2}' },
    { plugin: 'demo', box: box.id, level: 'warn', text: 'w' },
  ]);
  expect(logs[2]!.text).toContain('TypeError: bad');
});

test('bytes cross in both directions', async () => {
  const { open, calls } = bench(async ({ args }) => ({
    back: args[0] as Uint8Array,
    deep: [{ more: new Uint8Array([9]) }],
  }));
  const box = await open(`export default { async run(bytes) {
    const answer = await __host('echo', [new Uint8Array([...bytes, 3]).subarray(1)]);
    return { is: answer.back instanceof Uint8Array, back: answer.back, more: answer.deep[0].more };
  } }`);
  expect(await box.call(['run'], [new Uint8Array([1, 2])])).toEqual({
    is: true,
    back: new Uint8Array([2, 3]),
    more: new Uint8Array([9]),
  });
  expect(calls[0]!.args[0]).toEqual(new Uint8Array([2, 3]));
});

test('raw JSON arrives parsed and can be narrowed on the way', async () => {
  const text = JSON.stringify({
    items: [{ metadata: { name: 'web', labels: { 'a.b': 1, c: 2 } }, spec: 1 }],
    kind: 'List',
  });
  const { open } = bench(async ({ args }) => ({ status: 200, body: new RawJson(text, args[0] as string[]) }));
  const box = await open(`export default { run: (pick) => __host('get', [pick]) }`);
  expect(await box.call(['run'], [])).toEqual({ status: 200, body: JSON.parse(text) });
  expect(
    await box.call(['run'], [['items.*.metadata.name', ['items', '*', 'metadata', 'labels', 'a.b'], 'missing']]),
  ).toEqual({
    status: 200,
    body: { items: [{ metadata: { name: 'web', labels: { 'a.b': 1 } } }] },
  });
});

test('broken raw JSON is an error inside the box', async () => {
  const { open } = bench(async ({ args }) => new RawJson('{"a":', args[0] as string[]));
  const box = await open(`export default { run: (pick) => __host('get', [pick]).catch((error) => error.name) }`);
  expect(await box.call(['run'], [])).toBe('SyntaxError');
  expect(await box.call(['run'], [['a']])).toBe('LimitError');
});

test('local time is the local time of the host', async () => {
  const value = await run('return [0, 6].map((month) => new Date(2027, month, 1).getTimezoneOffset())');
  expect(value).toEqual([0, 6].map((month) => new Date(2027, month, 1).getTimezoneOffset()));
});
