import { readFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Metafile, Plugin } from 'esbuild';

const space = 'lazy-commonjs';
const passed = Symbol('resolved');

const isCommonJs = async (path: string) => {
  if (/\.cjs$/.test(path)) return true;
  if (!/\.js$/.test(path) || /^(import|export)\b/m.test(await readFile(path, 'utf8'))) return false;
  for (let folder = dirname(path); basename(folder) !== 'node_modules'; folder = dirname(folder)) {
    const text = await readFile(join(folder, 'package.json'), 'utf8').catch(() => undefined);
    if (text !== undefined) return (JSON.parse(text) as { type?: string }).type !== 'module';
    if (folder === dirname(folder)) break;
  }
  return true;
};

export const lazyCommonJs: Plugin = {
  name: space,
  setup(context) {
    context.onResolve({ filter: /^[^./]/ }, async ({ path, kind, importer, resolveDir, pluginData }) => {
      if (kind !== 'dynamic-import' || pluginData === passed) return undefined;
      const found = await context.resolve(path, { kind, importer, resolveDir, pluginData: passed });
      if (found.errors.length > 0 || found.external || found.namespace !== 'file') return found;
      return (await isCommonJs(found.path)) ? { path: found.path, namespace: space } : found;
    });
    context.onLoad({ filter: /.*/, namespace: space }, async ({ path }) => {
      const names = Object.keys(await import(pathToFileURL(path).href)).filter((name) => name !== 'default');
      const values = names.map((name, at) => `const v${at} = all[${JSON.stringify(name)}];`);
      const list = names.map((name, at) => `v${at} as ${JSON.stringify(name)}`);
      const contents = [
        `const all = require(${JSON.stringify(path)});`,
        ...values,
        `export { all as default${list.map((one) => `, ${one}`).join('')} };`,
      ].join('\n');
      return { contents, resolveDir: dirname(path), loader: 'js' };
    });
  },
};

const wantedNames = (list: string) =>
  list
    .split(',')
    .map((one) => one.split(/[:=]/)[0]!.trim())
    .filter((name) => name !== '' && !name.startsWith('...'));

const uses: [RegExp, (found: RegExpExecArray) => { file: string; names: string[] }][] = [
  [
    /\{([^{}]*)\}\s*=\s*await import\("\.\/([^"]+)"\)(?!\.)/g,
    ([, names, file]) => ({ file: file!, names: wantedNames(names!) }),
  ],
  [
    /import\("\.\/([^"]+)"\)\.then\(\(?\{([^{}]*)\}\)?\s*=>/g,
    ([, file, names]) => ({ file: file!, names: wantedNames(names!) }),
  ],
  [
    /import\("\.\/([^"]+)"\)\.then\(\(?(\w+)\)?\s*=>\s*\2\.(\w+)/g,
    ([, file, , name]) => ({ file: file!, names: [name!] }),
  ],
  [/\(await import\("\.\/([^"]+)"\)\)\.(\w+)/g, ([, file, name]) => ({ file: file!, names: [name!] })],
];

export const checkLazyNames = async (out: string, { outputs }: Metafile) => {
  const exported = new Map(Object.entries(outputs).map(([path, { exports }]) => [basename(path), new Set(exports)]));
  const faults: string[] = [];
  let checked = 0;
  for (const name of exported.keys()) {
    if (!name.endsWith('.js')) continue;
    const text = await readFile(join(out, name), 'utf8');
    for (const [pattern, read] of uses) {
      for (const found of text.matchAll(pattern)) {
        const { file, names } = read(found);
        const known = exported.get(file);
        if (!known) continue;
        checked += names.length;
        for (const one of names)
          if (!known.has(one)) faults.push(`${name} takes ${one} from ${file}, which has no such export`);
      }
    }
  }
  if (faults.length > 0) throw new Error(`Lazy imports do not fit\n${faults.join('\n')}`);
  if (checked === 0) throw new Error('The check of lazy imports found nothing to check');
};
