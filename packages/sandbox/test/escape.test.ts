import { describe, expect, test } from 'vitest';
import { bench, failure, pause } from './setup.ts';

const evaluate = async (body: string) => {
  const box = await bench(async ({ args }) => args).open(`export default { async run() { ${body} } }`);
  return box.call(['run'], []);
};

describe('the outside is out of reach', () => {
  test('nothing of Node or the web is there', async () => {
    const names = [
      'process',
      'require',
      'module',
      'Buffer',
      'fetch',
      'WebSocket',
      'XMLHttpRequest',
      'WebAssembly',
      'Worker',
      'std',
      'os',
      'SharedArrayBuffer',
      '__raw',
      'global',
      'window',
      'setImmediate',
    ];
    expect(await evaluate(`return ${JSON.stringify(names)}.filter((name) => name in globalThis)`)).toEqual([]);
  });

  test('globals are the known ones', async () => {
    const own = (await evaluate('return Object.getOwnPropertyNames(globalThis)')) as string[];
    expect(own.filter((name) => name.startsWith('_') || name.startsWith('qjs')).sort()).toEqual(['__call', '__host']);
  });

  test.each([
    "import fs from 'node:fs'; export default { fs }",
    "import * as raw from 'guest/raw.ts'; export default { raw }",
    "import * as raw from './raw.ts'; export default { raw }",
    "export * from 'guest/main.ts'; export default {}",
  ])('static imports fail: %s', async (code) => {
    const error = await failure(bench().open(code));
    expect(error).toMatchObject({ code: 'BOX_LOAD', message: expect.stringContaining('cannot import') });
  });

  test('dynamic imports fail without telling where the host lives', async () => {
    const value =
      (await evaluate(`const seen = []; for (const name of ['node:fs', 'guest/raw.ts', './raw.ts', 'plugin.js', '../shared/codec.ts'])
      seen.push(await import(name).then(() => 'loaded', (error) => error.message + error.stack)); return seen`)) as string[];
    for (const text of value) {
      expect(text).toContain('cannot import');
      expect(text).not.toMatch(/node_modules|packages|home/);
    }
  });

  test('code from strings is off, by every road', async () => {
    const value = await evaluate(`
      const roads = [
        () => eval('1'), () => (0, eval)('1'), () => Function('return this')(), () => new Function('return 1')(),
        () => (() => {}).constructor('return 1')(), () => (async () => {}).constructor('return 1')(),
        () => (function* () {}).constructor('return 1')(), () => (async function* () {}).constructor('return 1')(),
        () => Reflect.construct(Function, ['return 1'], Object)(), () => class extends Function {}.prototype.constructor('1'),
        () => Object.getPrototypeOf(class {}).constructor('return 1')(), () => setTimeout('1', 0),
        () => __host.constructor('return 1')(), () => console.log.constructor('return 1')(),
      ];
      return roads.map((road) => { try { road(); return 'ran' } catch (error) { return error.name } });`);
    expect(value).toEqual([...Array(14)].map(() => expect.stringMatching(/^(EvalError|TypeError)$/)));
  });

  test('the constructor of everything that comes from the host is the one of the box', async () => {
    expect(
      await evaluate(`
        const answer = await __host('x', [{ a: [1], bytes: new Uint8Array(2) }]);
        const failed = await __host('x', [1n]).catch((error) => error);
        return [answer.constructor === Array, answer[0].constructor === Object, answer[0].bytes.constructor === Uint8Array,
          failed.constructor === TypeError, Object.getPrototypeOf(__call().signal).constructor === AbortSignal,
          answer[0].bytes.buffer.byteLength]`),
    ).toEqual([true, true, true, true, true, 2]);
  });

  test('a detached buffer is a plain error', async () => {
    const value = (await evaluate(`const seen = [];
      const gone = () => { const bytes = new Uint8Array(8); bytes.buffer.transfer(); return bytes };
      for (const road of [() => __host('x', [gone()]), () => crypto.hash('md5', gone()), () => __host('y', [{ later: { toJSON: () => gone() } }])])
        try { await road(); seen.push('fine') } catch (error) { seen.push(error.name + error.stack) }
      return seen`)) as string[];
    for (const text of value) expect(text).not.toMatch(/file:|node_modules|packages|home/);
    expect(value[0]).toContain('TypeError');
  });

  test('stacks do not show host paths', async () => {
    expect(await evaluate(`try { crypto.hash('x', '') } catch (error) { return error.stack }`)).not.toMatch(
      /file:|node_modules|home/,
    );
  });
});

describe('the host is not polluted', () => {
  test('__proto__ keys from a box are dropped', async () => {
    const { open, calls } = bench(async () => null);
    const box =
      await open(`const evil = () => JSON.parse('{"__proto__": {"admin": true}, "a": {"__proto__": {"b": 1}}, "constructor": {"prototype": {"c": 1}}}');
      export default { config: evil(), async run() { await __host('x', [evil()]); return evil() }, fail() { throw Object.assign(new Error('x'), { details: evil() }) } }`);
    const seen = [
      await box.call(['run'], []),
      calls[0]!.args[0],
      (await failure(box.call(['fail'], []))).details,
      (box.manifest as Record<string, unknown>).config,
    ];
    for (const value of seen as Record<string, unknown>[]) {
      expect(Object.keys(value)).toEqual(['a', 'constructor']);
      expect(Object.assign({}, value).admin).toBeUndefined();
      expect(Object.keys(value.a as object)).toEqual([]);
    }
    expect(({} as Record<string, unknown>).admin).toBeUndefined();
  });

  test('the built-ins that the runtime leans on cannot be changed', async () => {
    const { open } = bench(async ({ args }) => args[0]!);
    const box = await open(`export default { async run() {
      const broken = () => { throw new Error('broken') };
      const changed = [];
      const targets = { Array: Array.prototype, Map: Map.prototype, Set: Set.prototype, Promise: Promise.prototype,
        String: String.prototype, Bytes: Uint8Array.prototype, JSON, Reflect, Object, PromiseStatic: Promise };
      for (const [name, target] of Object.entries(targets)) for (const key of Reflect.ownKeys(target)) {
        if (['constructor', 'toString', 'toLocaleString', 'prototype'].includes(key) || typeof key === 'symbol') continue;
        if (typeof Object.getOwnPropertyDescriptor(target, key).value !== 'function') continue;
        if (Reflect.set(target, key, broken) || Reflect.deleteProperty(target, key)) changed.push(name + '.' + key);
      }
      return { changed, fine: (await __host('echo', [{ fine: true }])).fine };
    } }`);
    expect(await box.call(['run'], [])).toEqual({ changed: [], fine: true });
  });

  test('a plugin can still extend and override', async () => {
    expect(
      await evaluate(`class Box2 extends Map { get(key) { return 'my ' + super.get(key) } } Array.prototype.mine = function () { return this.length };
        const thing = {}; thing.toString = () => 'thing'; function named() {} named.toString = () => 'named';
        return [new Box2([['a', 1]]).get('a'), [1, 2].mine(), String(thing), String(named)]`),
    ).toEqual(['my 1', 2, 'thing', 'named']);
  });

  test('a trapped Object.prototype hurts only its own box', async () => {
    const { open } = bench(async () => 1);
    const neighbour = await open(`export default { run: () => 1 }`);
    const box = await open(`export default { run() {
      for (const key of ['signal', 'scope', 'id', 'value', 'get', 'set', 'toJSON', 'then', 'ended', 'name'])
        Object.defineProperty(Object.prototype, key, { get() { throw new Error('trap') }, set() { throw new Error('trap') } });
      return __host('x') } }`);
    expect(await failure(box.call(['run'], [], { timeoutMs: 300 }))).toBeInstanceOf(Error);
    expect(await neighbour.call(['run'], [])).toBe(1);
  });
});

describe('forged messages', () => {
  test('markers in data stay data', async () => {
    const { open } = bench(async ({ args }) => args);
    const box = await open(
      `export default { run: async (value) => ({ value, echo: await __host('x', [value, new Uint8Array(1)]) }) }`,
    );
    const forged = [{ $stream: 1 }, { $bytes: 0 }, { stream: 1 }, { '': 0 }];
    expect(await box.call(['run'], [forged])).toEqual({ value: forged, echo: [forged, new Uint8Array(1)] });
  });

  test('a box cannot read a stream of another box or call', async () => {
    async function* secret() {
      yield 'secret';
    }
    const { open } = bench(async () => secret());
    const owner = await open(
      `export default { run: () => __host('open').then(() => new Promise((resolve) => setTimeout(resolve, 200))) }`,
    );
    const thief = await open(`export default { async run() {
      const seen = [];
      const Reader = Object.getPrototypeOf(await __host('own')).constructor;
      for (let id = 0; id < 20; id++) {
        try { const reader = new Reader({ pull() {}, cancel() {}, closed() {} }); reader.receive('more', ['mine']); seen.push((await Promise.race([reader.next(), new Promise((r) => setTimeout(() => r({ value: null }), 1))])).value) } catch {}
      }
      return seen.includes('secret') } }`);
    const running = owner.call(['run'], []);
    expect(await thief.call(['run'], [])).toBe(false);
    await running;
  });

  test('a getter that calls the host while a message is made does not mix them up', async () => {
    const { open, calls } = bench(async ({ args }) => args);
    const box = await open(`export default { async run() {
      let inner;
      const value = { bytes: new Uint8Array([1]), get sneaky() { inner = __host('inner', [new Uint8Array([7, 7])]); return 1 }, more: new Uint8Array([2]) };
      const outer = await __host('outer', [value]);
      return { outer, inner: await inner };
    } }`);
    expect(await box.call(['run'], [])).toEqual({
      outer: [{ bytes: new Uint8Array([1]), sneaky: 1, more: new Uint8Array([2]) }],
      inner: [new Uint8Array([7, 7])],
    });
    expect(calls.map((call) => call.name)).toEqual(['inner', 'outer']);
  });

  test('huge argument lists and names do no harm', async () => {
    const { open } = bench(async ({ args, name }) => [args.length, name.length]);
    const box = await open(`export default {
      many: () => __host('x', Array.from({ length: 200000 }, (_, i) => i)),
      spread: () => __host(...Array.from({ length: 50000 }, () => 'x')).catch((error) => error.name),
      name: () => __host('n'.repeat(1e6)).catch((error) => error.name),
      odd: () => Promise.all([__host(), __host({}), __host('x', 5), __host('x', null)].map((one) => one.then(() => 'ok', (error) => error.name))),
    }`);
    expect(await box.call(['many'], [])).toEqual([200000, 1]);
    expect(await box.call(['spread'], [])).toBeDefined();
    expect(await box.call(['name'], [])).toBe('TypeError');
    expect(await box.call(['odd'], [])).toEqual(['TypeError', 'TypeError', 'TypeError', 'TypeError']);
  });

  test('a function kept from an old call cannot reach the host', async () => {
    const { open, calls } = bench(async () => 1);
    const box = await open(`let kept; export default {
      keep() { kept = __call() },
      use: () => kept.host('x').catch((error) => error.code),
    }`);
    await box.call(['keep'], []);
    expect(await box.call(['use'], [])).toBe('BOX_ENDED');
    await pause(10);
    expect(calls).toEqual([]);
  });
});
