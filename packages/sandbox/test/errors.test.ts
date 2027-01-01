import { build } from 'esbuild';
import { expect, test } from 'vitest';
import { BoxError, PluginError } from '../src/index.ts';
import { bench, failure } from './setup.ts';

const SOURCE = `interface Input { value: string }

function deep(input: Input): never {
  throw Object.assign(new TypeError('No such ' + input.value), { code: 'E_NONE', details: { value: input.value } });
}

export default {
  run: async (value: string) => {
    await null;
    deep({ value });
  },
  spin: () => {
    for (;;) {}
  },
};
`;

async function bundle() {
  const result = await build({
    stdin: { contents: SOURCE, sourcefile: 'src/plugin.ts', loader: 'ts' },
    bundle: true,
    format: 'esm',
    target: 'es2023',
    platform: 'neutral',
    minify: true,
    sourcemap: 'external',
    outfile: 'plugin.js',
    write: false,
  });
  const text = (end: string) => result.outputFiles.find((file) => file.path.endsWith(end))!.text;
  return { code: text('.js'), sourceMap: text('.map') };
}

test('a plugin error keeps its data and points to the source', async () => {
  const box = await bench().open('', await bundle());
  const error = await failure(box.call(['run'], ['lamp']));
  expect(error).toBeInstanceOf(PluginError);
  expect(error).toMatchObject({
    name: 'TypeError',
    message: 'No such lamp',
    code: 'E_NONE',
    details: { value: 'lamp' },
  });
  expect(error.stack).toContain('src/plugin.ts:4:');
  expect(error.stack).toContain('src/plugin.ts:10:');
  expect(error.stack).not.toContain('guest/');
});

test('an endless loop says where it was', async () => {
  const box = await bench().open('', await bundle());
  const error = await failure(box.call(['spin'], []));
  expect(error).toMatchObject({ code: 'BOX_SLICE' });
  expect(error.stack).toContain('at spin (src/plugin.ts:');
});

test('a host error keeps its data, without the host stack', async () => {
  const { open } = bench(async () => {
    throw Object.assign(new RangeError('Not found'), { code: 404, details: { path: '/x' } });
  });
  const box = await open(`export default { run: () => __host('get').catch((error) =>
    [error instanceof Error, error.name, error.message, error.code, error.details, error.stack.includes('/')]) }`);
  const [isError, ...rest] = (await box.call(['run'], [])) as unknown[];
  expect(isError).toBe(true);
  expect(rest.slice(0, 4)).toEqual(['RangeError', 'Not found', '404', { path: '/x' }]);
});

test('strange things can be thrown', async () => {
  const box = await bench().open(`export default {
    text() { throw 'plain' }, nothing() { throw undefined },
    trap() { throw new Proxy({}, { get() { throw 1 } }) },
    getter() { throw { get message() { throw 2 } } },
    big() { throw new Error('x'.repeat(1e6)) },
    cyclic() { const details = {}; details.self = details; throw Object.assign(new Error('c'), { details }) },
    bigint() { return 1n },
  }`);
  expect(await failure(box.call(['text'], []))).toMatchObject({ message: 'plain' });
  expect(await failure(box.call(['nothing'], []))).toMatchObject({ message: 'undefined' });
  expect(await failure(box.call(['trap'], []))).toMatchObject({ message: 'An error that cannot be read' });
  expect(await failure(box.call(['getter'], []))).toMatchObject({ message: 'An error that cannot be read' });
  expect((await failure(box.call(['big'], []))).message.length).toBeLessThan(20_000);
  expect(await failure(box.call(['cyclic'], []))).toBeInstanceOf(PluginError);
  expect(await failure(box.call(['bigint'], []))).toMatchObject({ name: 'TypeError' });
  expect(box.dead).toBeUndefined();
});

test('a plugin that cannot load says why', async () => {
  const { open } = bench();
  const load = (code: string) => failure(open(code));
  expect(await load('export default {')).toMatchObject({
    code: 'BOX_LOAD',
    message: expect.stringContaining('SyntaxError'),
  });
  expect(await load('null.x; export default {}')).toMatchObject({
    code: 'BOX_LOAD',
    message: expect.stringContaining('TypeError'),
  });
  expect(await load('export const a = 1')).toMatchObject({ code: 'BOX_LOAD' });
  expect(await load('const a = {}; a.a = a; export default a')).toMatchObject({ code: 'BOX_LOAD' });
  expect(await load('await new Promise(() => {}); export default {}')).toMatchObject({ code: 'BOX_LOAD' });
  expect(await load('await __host("x"); export default {}')).toMatchObject({ code: 'BOX_LOAD' });
  expect(await load('for (;;) {} export default {}')).toMatchObject({ code: 'BOX_SLICE' });
  const error = await load('export default (() => {\n  null.x;\n})()');
  expect(error).toBeInstanceOf(BoxError);
  expect(error.stack).toContain('plugin.js:2:');
  expect((await open('export default { ok: 1 }')).manifest).toEqual({ ok: 1 });
});
