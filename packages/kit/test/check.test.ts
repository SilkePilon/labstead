import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { listPlugins } from '../src/build/all.ts';
import { type Builder, createBuilder } from '../src/build/index.ts';
import { checkFolder } from '../src/check/folder.ts';

let builder: Builder;
let folder: string;
beforeAll(async () => {
  builder = createBuilder();
  folder = await mkdtemp(join(tmpdir(), 'labstead-check-'));
});
afterAll(async () => {
  await builder.close();
  await rm(folder, { recursive: true });
});

const plugin = (body: string) => `export default { id: 'weather', name: 'Weather', ${body} };`;
async function check(files: Record<string, string>, name = 'weather') {
  const path = join(folder, name);
  await rm(path, { recursive: true, force: true });
  for (const [file, text] of Object.entries(files)) {
    await mkdir(dirname(join(path, file)), { recursive: true });
    await writeFile(join(path, file), text);
  }
  const problems = await checkFolder(await builder.build(path), path);
  return problems.map(({ where, text }) => `${where}: ${text}`);
}

const complete = {
  'plugin.ts': plugin("reach: ['api.example.com'], test: (lab) => lab.get('https://api.example.com/v1')"),
  'README.md': '# Weather\n\nShows the weather.\n',
  'test/plugin.test.ts': '',
};

test('accepts a complete folder', async () => {
  expect(await check(complete)).toEqual([]);
});

test('asks for a README and tests', async () => {
  expect(await check({ 'plugin.ts': complete['plugin.ts'] })).toEqual([
    'README.md: There is no README.md',
    'test: There are no tests',
  ]);
});

test('compares reach with the code', async () => {
  const code = plugin(
    "reach: ['api.example.com', 'old.example.com'], test: (lab) => lab.get('https://api.example.com'), run: (lab) => lab.post('https://new.example.com')",
  );
  expect(await check({ ...complete, 'plugin.ts': code })).toEqual([
    'reach: The code asks new.example.com, which is not allowed',
    'reach.old.example.com: The code never names this host',
  ]);
});

test('a link in the guide does not count as use, a request does', async () => {
  const guide = "connect: { guide: { docs: 'https://api.example.com/docs' } }, reach: ['api.example.com']";
  expect(await check({ ...complete, 'plugin.ts': plugin(guide) })).toEqual([
    'reach.api.example.com: The code never names this host',
  ]);
  const both = `${guide}, test: (lab) => lab.get('https://api.example.com/v1')`;
  expect(await check({ ...complete, 'plugin.ts': plugin(both) })).toEqual([]);
});

test('finds real data in fixtures', async () => {
  const text = `${JSON.stringify({ calls: { 'GET /': { ok: true, ip: '10.1.2.3' } } }, null, 2)}\n`;
  expect(await check({ ...complete, 'test/fixtures/real.json': text })).toEqual([
    'test/fixtures/real.json:5: This looks like a real address, name or key',
  ]);
});

test('compares the folder with the id', async () => {
  expect(await check(complete, 'rain')).toEqual(['id: The folder is "rain", the id is "weather"']);
});

test('checks the hosts of shared code too', async () => {
  const root = join(folder, 'family');
  await mkdir(join(root, '_shared'), { recursive: true });
  await writeFile(join(root, '_shared/ask.ts'), "export const ask = (lab) => lab.get('https://api.example.com/v1');");
  for (const [file, text] of Object.entries(complete)) {
    await mkdir(dirname(join(root, 'weather', file)), { recursive: true });
    await writeFile(join(root, 'weather', file), text);
  }
  const code = `import { ask } from '../_shared/ask.ts';\n${plugin('reach: [], test: ask')}`;
  await writeFile(join(root, 'weather/plugin.ts'), code);
  const built = await builder.build(join(root, 'weather'));
  const problems = await checkFolder(built, join(root, 'weather'));
  expect(problems.map(({ text }) => text)).toEqual(['The code asks api.example.com, which is not allowed']);
  expect(await listPlugins(root)).toEqual(['weather']);
});
