import { mkdtemp, readFile as readText, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBoxes } from '@labstead/sandbox';
import { checkPlugin } from '@labstead/sdk/check';
import { build } from 'esbuild';
import { expect, test } from 'vitest';
import { buildAll } from '../src/build/all.ts';
import { createBuilder } from '../src/build/index.ts';
import { compile, fillPath } from '../src/file/expression.ts';
import { readFile } from '../src/file/read.ts';
import { fromText, readDeclaration } from '../src/ready/index.ts';
import { openPlugin } from '../src/test/index.ts';

const solar = fileURLToPath(new URL('./plugins/solar.yaml', import.meta.url));
const answers = {
  'GET /api/info': { firmware: '3.2.1-beta' },
  'GET /api/now': { kilowatts: 1.25, today: 5400 },
  'GET /api/panels?days=7': {
    panels: [
      { serial: 11, number: 1, watts: '210.5', side: 's', enabled: true },
      { serial: 12, number: 2, watts: 180, side: 'n', enabled: true },
      { serial: 13, number: 3, watts: 90, side: 'w', enabled: false },
      { serial: 14, number: 4, watts: -1, side: 'w', enabled: true },
    ],
  },
  'PUT /api/panels/11/limit': {},
};

test('a plugin of one file passes all rules', async () => {
  const builder = createBuilder();
  const { plugin, manifest } = await builder.build(solar);
  await builder.close();
  expect(checkPlugin(plugin)).toEqual([]);
  expect(manifest).toMatchObject({
    id: 'solar',
    provides: ['panel', 'powerMeter'],
    kinds: [{ id: 'panel', own: 'solar' }],
  });
});

test('reads, filters and renames', async () => {
  await using plugin = await openPlugin(solar, { answers, fields: { address: 'http://192.0.2.30', key: 'x' } });
  expect(await plugin.test()).toEqual({ version: '3.2.1' });
  const { panel, powerMeter } = await plugin.collect();
  expect(panel).toMatchObject([
    { id: '11', name: 'Panel 1', power: 210.5, roof: 'South' },
    { id: '12', name: 'Panel 2', power: 180, roof: 'Other' },
  ]);
  expect(powerMeter).toMatchObject([{ id: 'total', power: 1250, energy: 5400 }]);
  await plugin.act('limit', '11', { watts: 100 });
  expect(plugin.changes).toMatchObject([
    { method: 'PUT', path: '/api/panels/11/limit', body: { watts: 100, reason: 'Limit of Panel 1' } },
  ]);
});

const scope = {
  '': {
    a: { b: [{ c: 1 }, { c: 2 }] },
    name: 'web:1.2',
    size: '1.5 GiB',
    on: 'yes',
    list: [3, 9, 1],
    'odd key': 4,
    at: '2027-01-01T00:00:00Z',
    none: null,
  },
  item: { id: '../admin' },
};
test.each<[string, unknown]>([
  ['plain', 'plain'],
  ['.a.b[1].c', 2],
  ['.a.b.0.c', 1],
  ['.["odd key"]', 4],
  ['.missing.deeper', undefined],
  ['.none or .missing or 5', 5],
  ['.name | before ":"', 'web'],
  ["{.name | after ':'} now", '1.2 now'],
  ['.size | bytes', 1_610_612_736],
  ['.on | map yes=true else=false', true],
  ['.on == yes', true],
  ['.a.b[0].c >= 2', false],
  ['.list | sum | divide 2 | round 1', 6.5],
  ['.list | highest', 9],
  ['.list | join "-"', '3-9-1'],
  ['.at | time', 1_798_761_600_000],
  ['.constructor', undefined],
  ['.list.length', undefined],
])('%s', (text, expected) => {
  expect(compile(text)(scope)).toEqual(expected);
});

test.each([['.a | explode'], ['.a == '], ['.name | before "'], ['$process.env'], ['{name}'], ['.a..b']])(
  'refuses %s',
  (text) => {
    expect(() => compile(text)).toThrow();
  },
);

test('a value cannot leave its place in a path', () => {
  expect(fillPath('/users/{$item.id}', scope)).toBe('/users/..%2Fadmin');
});

test('names the line of a mistake', () => {
  const base = 'id: a\nname: A\nwhat: A\nabout: A.\ngroup: Home\n';
  expect(() => readFile('a.yaml', `${base}collect:\n  x:\n    every: 1m\n    items: {}\n`)).toThrow(
    'a.yaml:7 collect.x needs one of get',
  );
  const wrong = `${base}collect:\n  x:\n    every: 1m\n    get: /\n    items:\n      app:\n        id: .id\n        name: .name | shout\n`;
  expect(() => readFile('a.yaml', wrong)).toThrow('a.yaml:13 collect.x.items.app.name There is no "shout"');
  expect(() => readFile('a.yaml', 'id: [')).toThrow('a.yaml:1 is not valid YAML');
  expect(() => readFile('a.yaml', `${base}collect: {}\nrun: rm\n`)).toThrow('run');
});

test('a folder may hold plugin.yaml', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'labstead-file-'));
  await writeFile(join(folder, 'plugin.yaml'), 'id: a\nname: A\nwhat: A\nabout: A.\ngroup: Home\ncollect: {}\n');
  const builder = createBuilder();
  expect((await builder.build(folder, { from: 'own' })).manifest).toMatchObject({ id: 'a', from: 'own' });
  await builder.close();
  await rm(folder, { recursive: true });
});

test('one bundled runner serves every file without esbuild', async () => {
  const out = await mkdtemp(join(tmpdir(), 'labstead-runner-'));
  await buildAll(fileURLToPath(new URL('./plugins', import.meta.url)), out, { only: ['pool'] });
  const runner = JSON.parse(await readText(join(out, '_file.json'), 'utf8')) as { code: string };
  const text = (await readText(solar, 'utf8')).replace('Power and panels', () => 'Cost in $& and "quotes"');
  const { code } = fromText(text, runner);
  const boxes = createBoxes({ onHostCall: async () => null, onLog: () => {} });
  const plugin = await readDeclaration(boxes, 'solar', code);
  expect(plugin).toMatchObject({ id: 'solar', what: 'Cost in $& and "quotes"' });
  await boxes.close();
  expect(() => fromText('id: 1', runner)).toThrow('plugin.yaml');
  expect(() => fromText(text, { code: 'other' })).toThrow('not the runner');
  await rm(out, { recursive: true });
});

test('the module for production does not need esbuild', async () => {
  const builder = await build({
    entryPoints: [fileURLToPath(new URL('../src/ready/index.ts', import.meta.url))],
    bundle: true,
    write: false,
    metafile: true,
    platform: 'node',
    packages: 'external',
    format: 'esm',
  });
  const needed = Object.values(builder.metafile.outputs).flatMap(({ imports }) => imports.map(({ path }) => path));
  expect(needed).not.toContain('esbuild');
});
