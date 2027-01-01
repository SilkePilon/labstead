import { execFile } from 'node:child_process';
import { access, mkdir, readFile as readText, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { checkPlugin } from '@labstead/sdk/check';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { parse, parseAllDocuments } from 'yaml';
import { type Builder, createBuilder } from '../src/build/index.ts';
import { usage as buildUsage } from '../src/commands/build.ts';
import { usage as checkUsage } from '../src/commands/check.ts';
import { usage as newUsage } from '../src/commands/new.ts';
import { usage as tryUsage } from '../src/commands/try.ts';
import { readFile as readPluginFile } from '../src/file/read.ts';
import { fixture, openPlugin } from '../src/test/index.ts';
import { anchorsOf, type Example, folder, placeOf, readPages, withoutCode } from './docs/pages.ts';
import { isWhole, topKeys, wrapLab, wrapPart } from './docs/wrap.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const desk = join(root, 'plugins/node_modules/.cache', `docs-${process.pid}`);
const run = promisify(execFile);
const pages = await readPages();
const all = pages.flatMap(({ examples }) => examples);
const of = (...languages: string[]) => all.filter(({ language }) => languages.includes(language));
const named = (examples: Example[]) => examples.map((example) => [placeOf(example), example] as const);

const scripts = of('ts');
const isTest = ({ marks }: Example) => marks.includes('test');
const isPart = ({ marks }: Example) => marks.includes('part');
const isLab = ({ marks }: Example) => marks.includes('lab');
const isExtra = ({ marks }: Example) => marks.includes('extra');
const fileOf = (example: Example) => `${placeOf(example).replaceAll(/[^a-z0-9]/gi, '-')}/plugin.ts`;
const textOf = (example: Example) => {
  if (isPart(example)) return wrapPart(example);
  return isLab(example) ? wrapLab(example) : example.text;
};

let builder: Builder;
beforeAll(async () => {
  builder = createBuilder();
  await mkdir(desk, { recursive: true });
  await Promise.all(
    scripts.map(async (example) => {
      const path = join(desk, fileOf(example));
      await mkdir(join(path, '..'), { recursive: true });
      await writeFile(path, textOf(example));
    }),
  );
  const files = scripts.filter((example) => !isExtra(example));
  const options = (types: string, examples: Example[]) =>
    JSON.stringify({
      extends: join(root, 'tsconfig.base.json'),
      compilerOptions: { types: [types], noUnusedLocals: false, noUnusedParameters: false },
      files: examples.map(fileOf),
    });
  await writeFile(
    join(desk, 'box.json'),
    options(
      '@labstead/sdk/box',
      files.filter((example) => !isTest(example)),
    ),
  );
  await writeFile(join(desk, 'test.json'), options('node', files.filter(isTest)));
});
afterAll(async () => {
  await builder.close();
  await rm(desk, { recursive: true, force: true });
});

test('there are examples of every sort', () => {
  expect(scripts.filter(isWhole).length).toBeGreaterThan(0);
  expect(scripts.filter(isPart).length).toBeGreaterThan(0);
  expect(of('yaml').length).toBeGreaterThan(0);
  expect(all.filter(({ language }) => !['ts', 'yaml', 'json', 'sh', 'text'].includes(language)).map(placeOf)).toEqual(
    [],
  );
});

const compile = async (config: string) => {
  const binary = join(root, 'packages/kit/node_modules/.bin/tsc');
  const { stdout } = await run(binary, ['-p', join(desk, config)], { cwd: desk }).catch(
    (error: { stdout: string }) => error,
  );
  return stdout
    .split('\n')
    .filter(Boolean)
    .map((text) => {
      const [, file = '', line = ''] = /^(.*?)\((\d+),/.exec(text) ?? [];
      const example = scripts.find((one) => file === fileOf(one));
      return example ? `${placeOf(example)}, line ${line} of the example: ${text.slice(text.indexOf('error'))}` : text;
    });
};
test('the code of plugins compiles', async () => expect(await compile('box.json')).toEqual([]), 60_000);
test('the code of tests compiles', async () => expect(await compile('test.json')).toEqual([]), 60_000);

describe.concurrent('a whole plugin starts in the box and passes the rules', () => {
  test.each(named(scripts.filter((example) => isWhole(example) && !isTest(example))))('%s', async (_place, example) => {
    const { plugin } = await builder.build(join(desk, fileOf(example)).replace(/\/plugin\.ts$/, ''));
    expect(checkPlugin(plugin).filter(({ level }) => level === 'error')).toEqual([]);
  });
});

describe.concurrent('a part of a plugin passes the rules', () => {
  test.each(named(scripts.filter(isPart)))('%s', async (_place, example) => {
    const { plugin } = await builder.build(join(desk, fileOf(example)).replace(/\/plugin\.ts$/, ''));
    const own = topKeys(example.text);
    const wrong = checkPlugin(plugin).filter(({ level, where }) => level === 'error' && own.has(where.split('.')[0]!));
    expect(wrong).toEqual([]);
  });
});

describe.concurrent('the first plugin works with the answers of the real service', () => {
  const answers = new URL('./docs/alertmanager.json', import.meta.url);
  const source = (file: string) =>
    all.find(({ page, marks }) => page === 'first-plugin.md' && marks.includes(`file=${file}`))!.text;
  test.each(['plugin.yaml', 'plugin.ts'])('%s', async (file) => {
    const path = join(desk, `story-${file.replace('.', '-')}`, 'my-alerts');
    await mkdir(path, { recursive: true });
    await writeFile(join(path, file), source(file));
    await using plugin = await openPlugin(path, {
      answers: { ...(await fixture(answers)), 'POST /api/v2/silences': {} },
      fields: { address: 'http://192.0.2.10:9093' },
    });
    expect(await plugin.test()).toEqual({ version: '0.31.1' });
    const { issue = [] } = await plugin.collect();
    expect(issue).toContainEqual(
      expect.objectContaining({ name: 'Gate is open', level: 'bad', why: 'Nobody closed it' }),
    );
    expect(checkPlugin(plugin.stage.built.plugin)).toEqual([]);
    if (file === 'plugin.yaml') return;
    await plugin.act('mute', 'Gate is open', { time: 60_000 });
    expect(plugin.changes).toHaveLength(1);
  });
});

const partsIn = async (file: string, name: string) => {
  const text = await readText(join(root, 'packages/sdk/src', file), 'utf8');
  const start = text.indexOf(`export interface ${name}<`);
  const body = text.slice(text.indexOf('> {', start), text.indexOf('\n}', start));
  return [...body.matchAll(/^ {2}(?:readonly )?(\w+)\??[:(<]/gm)].map(([, part]) => part!);
};
test('the reference names every part of a plugin and of lab', async () => {
  const text = pages.find(({ name }) => name === 'reference.md')!.text;
  const plugin = (await partsIn('plugin.ts', 'PluginInput')).filter((part) => part !== 'uses');
  const lab = await partsIn('lab.ts', 'Lab');
  expect(plugin.length).toBeGreaterThan(30);
  expect(lab.length).toBeGreaterThan(25);
  expect(plugin.filter((part) => !new RegExp(`\\b${part}\\b`).test(text))).toEqual([]);
  const short = ['get', 'post', 'put', 'patch', 'delete'];
  expect(
    lab.filter((part) => !text.includes(`lab.${part}`) && !(short.includes(part) && text.includes(`\`${part}\``))),
  ).toEqual([]);
});

const base = {
  id: 'example',
  name: 'Example',
  what: 'An example',
  about: 'An example.',
  group: 'Other',
  icon: 'box',
  collect: {},
};
const item = { app: { id: 'one', name: 'One', state: 'running' } };
function specOf(text: string): object {
  const part = parse(text) as Record<string, unknown>;
  if ('get' in part || 'items' in part)
    return { ...base, collect: { one: { every: '1m', get: '/', items: item, ...part } } };
  return { ...base, ...part };
}
describe.concurrent('a plugin of one file is understood', () => {
  const files = of('yaml').filter(({ marks }) => !marks.includes('other'));
  test.each(named(files))('%s', async (place, example) => {
    if (!isPart(example)) {
      const path = join(desk, `${placeOf(example).replaceAll(/[^a-z0-9]/gi, '-')}.yaml`);
      await writeFile(path, example.text);
      const { plugin } = await builder.build(path);
      expect(checkPlugin(plugin).filter(({ level }) => level === 'error')).toEqual([]);
    } else readPluginFile(place, JSON.stringify(specOf(example.text)));
  });
  test.each(named(of('yaml').filter(({ marks }) => marks.includes('other'))))(
    '%s is valid YAML',
    (_place, { text }) => {
      for (const document of parseAllDocuments(text)) expect((document as { errors: unknown[] }).errors).toEqual([]);
    },
  );
});
test.each(named(of('json')))('%s is valid JSON', (_place, { text }) => void JSON.parse(text));

const commands: Record<string, string> = { build: buildUsage, check: checkUsage, new: newUsage, try: tryUsage };
test.each(named(of('sh')))('%s only has commands and options that exist', async (_place, { text }) => {
  const { scripts: known } = JSON.parse(await readText(join(root, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  };
  for (const [, script = '', rest = ''] of text.replaceAll('\\\n', ' ').matchAll(/^pnpm (\S+)(.*)$/gm)) {
    if (['install', 'exec'].includes(script)) continue;
    expect(Object.keys(known)).toContain(script);
    if (script !== 'plugin') continue;
    const [command = ''] = rest.trim().split(' ');
    expect(Object.keys(commands)).toContain(command);
    for (const [flag] of rest.matchAll(/(?<=\s)--[a-z-]+/g)) expect(commands[command], flag).toContain(flag);
  }
});

describe.each(pages.map(({ name, text }) => [name, text] as const))('%s', (name, text) => {
  test('has links that lead somewhere', async () => {
    const broken: string[] = [];
    for (const [, target = ''] of withoutCode(text).matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^https?:/.test(target)) continue;
      const [path = '', anchor] = target.split('#');
      const page = path === '' ? name : path;
      const exists = await access(join(folder, page)).then(
        () => true,
        () => false,
      );
      if (!exists) broken.push(target);
      else if (anchor !== undefined && page.endsWith('.md')) {
        const other = pages.find((one) => one.name === page)?.text ?? (await readText(join(folder, page), 'utf8'));
        if (!anchorsOf(other).has(anchor)) broken.push(target);
      }
    }
    expect(broken).toEqual([]);
  });
  test('has no long dashes and one title', () => {
    expect(withoutCode(text)).not.toMatch(/[—–]/);
    expect(withoutCode(text).match(/^# /gm)).toHaveLength(1);
  });
});
