import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { buildAll, listPlugins } from '../src/build/all.ts';
import { type Builder, createBuilder } from '../src/build/index.ts';

const plugins = fileURLToPath(new URL('./plugins', import.meta.url));
let builder: Builder;
let folder: string;

beforeAll(async () => {
  builder = createBuilder();
  folder = await mkdtemp(join(tmpdir(), 'labstead-kit-'));
});
afterAll(async () => {
  await builder.close();
  await rm(folder, { recursive: true });
});

async function write(name: string, files: Record<string, string>) {
  await mkdir(join(folder, name), { recursive: true });
  for (const [file, text] of Object.entries(files)) await writeFile(join(folder, name, file), text);
  return join(folder, name);
}
const own = { from: 'own' } as const;

test('makes the manifest from the declaration', async () => {
  const built = await builder.build(join(plugins, 'pool'));
  const { manifest } = built;
  expect(manifest).toMatchObject({
    id: 'pool',
    from: 'labstead',
    version: '0.1.0',
    sees: ['machine'],
    provides: ['heater', 'sensor'],
  });
  expect(manifest.kinds.map((kind) => [kind.id, kind.own])).toEqual([['heater', 'pool']]);
  expect(manifest.connect).toMatchObject({ via: 'http', signIn: false, fields: { address: { type: 'address' } } });
  expect(manifest.collectors).toEqual([{ id: 'water', every: '30s' }]);
  expect(manifest.actions.map(({ id, on, rule }) => [id, on, rule])).toEqual([
    ['heat', 'heater', 'allow'],
    ['drain', 'heater', 'ask'],
  ]);
  expect(built.readme).toContain('# Pool heater');
  expect(JSON.parse(built.map).sources.some((name: string) => name.endsWith('src/units.ts'))).toBe(true);
  expect(built.files.map((file) => file.slice(plugins.length + 1)).sort()).toEqual([
    'pool/README.md',
    'pool/plugin.ts',
    'pool/src/units.ts',
  ]);
});

test('gives the same hash for the same plugin', async () => {
  const [one, two] = await Promise.all([builder.build(join(plugins, 'pool')), builder.build(join(plugins, 'pool'))]);
  expect(one.hash).toBe(two.hash);
});

test('refuses files outside the folder of an own plugin', async () => {
  await writeFile(join(folder, 'key.txt'), 'key');
  const path = await write('outside', { 'plugin.ts': "import key from '../key.txt';\nexport default { id: key };" });
  await expect(builder.build(path, own)).rejects.toThrow('../key.txt is outside the folder of the plugin');
});

test('lets our own plugins share code with each other', async () => {
  await write('neighbor', { 'shared.ts': "export const name = 'Shared';" });
  const path = await write('sharing', {
    'plugin.ts': "import { name } from '../neighbor/shared.ts';\nexport default { id: 'sharing', name };",
  });
  const built = await builder.build(path);
  expect(built.manifest.name).toBe('Shared');
  expect(built.files).toContain(join(folder, 'neighbor/shared.ts'));
  await expect(builder.build(path, own)).rejects.toThrow('outside the folder of the plugin');
});

test('refuses modules of Node', async () => {
  const path = await write('node', {
    'plugin.ts': "import { readFile } from 'node:fs';\nexport default { id: 'node', readFile };",
  });
  await expect(builder.build(path, own)).rejects.toThrow('without node:fs');
});

test('names the line of a mistake', async () => {
  const path = await write('mistake', { 'plugin.ts': "export default {\n  id: 'mistake',,\n};" });
  await expect(builder.build(path, own)).rejects.toThrow(/plugin\.ts:2:17/);
});

test('never runs the code of a plugin in Node', async () => {
  const path = await write('curious', {
    'plugin.ts': "export default { id: 'curious', name: typeof process + typeof Buffer };",
  });
  expect((await builder.build(path, own)).manifest.name).toBe('undefinedundefined');
});

test('builds every plugin of a folder and goes on after a broken one', async () => {
  const root = join(folder, 'many');
  await write('many/good', { 'plugin.ts': "export default { id: 'good', name: 'Good' };" });
  await write('many/broken', { 'plugin.ts': 'export default {' });
  await write('many/node_modules', {});
  expect(await listPlugins(root)).toEqual(['broken', 'good']);
  const results = await buildAll(root, join(folder, 'dist'));
  expect(results.map(({ name, built }) => [name, built?.manifest.id])).toEqual([
    ['broken', undefined],
    ['good', 'good'],
  ]);
});
