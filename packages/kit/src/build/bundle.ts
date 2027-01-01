import { dirname, resolve } from 'node:path';
import { build, type Message } from 'esbuild';
import { KitError } from '../error.ts';
import { SPEC_MARK } from '../ready/fill.ts';
import { type Borders, closedImports, inside } from './resolve.ts';
import type { Source } from './source.ts';

export interface Bundle {
  code: string;
  map: string;
  files: string[];
}

const TARGET = 'es2023';

const codeEntry = (main: string) => `
import plugin from ${JSON.stringify(main)};
import { prepare } from '@labstead/sdk/runtime';
export default prepare(plugin);
`;
const fileEntry = `
import { fromFile } from '@labstead/kit/file';
import { prepare } from '@labstead/sdk/runtime';
export default prepare(fromFile(JSON.parse(${SPEC_MARK})));
`;

const say = (message: Message) => {
  const { location, text } = message;
  return location && location.file !== '<stdin>'
    ? `${location.file}:${location.line}:${location.column + 1} ${text}`
    : text;
};

const isFailure = (error: unknown): error is { errors: Message[] } =>
  error instanceof Error && Array.isArray((error as { errors?: unknown }).errors);

interface Entry extends Borders {
  name: string;
  folder: string;
  contents: string;
}

export const bundle = ({ name, folder, main }: Source, ours: boolean): Promise<Bundle> =>
  run({ name, folder, contents: codeEntry(main), root: ours ? dirname(folder) : folder, packages: ours });
export const bundleRunner = (): Promise<Bundle> => {
  const folder = import.meta.dirname;
  return run({
    name: 'The runner for plugins of one file',
    folder,
    contents: fileEntry,
    root: folder,
    packages: false,
  });
};

async function run({ name, folder, contents, root, packages }: Entry): Promise<Bundle> {
  const result = await build({
    absWorkingDir: folder,
    stdin: {
      contents,
      resolveDir: folder,
      loader: 'js',
    },
    outfile: 'plugin.js',
    bundle: true,
    write: false,
    metafile: true,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    conditions: ['import'],
    target: TARGET,
    minifySyntax: true,
    minifyWhitespace: true,
    keepNames: false,
    charset: 'utf8',
    legalComments: 'none',
    sourcemap: 'external',
    tsconfigRaw: {},
    logLevel: 'silent',
    loader: { '.svg': 'text', '.txt': 'text', '.sh': 'text', '.yaml': 'text', '.yml': 'text', '.md': 'text' },
    plugins: [closedImports({ root, packages })],
  }).catch((error: unknown) => {
    if (!isFailure(error)) throw error;
    throw new KitError(`${name} does not build\n${error.errors.map(say).join('\n')}`);
  });
  const text = (suffix: string) => result.outputFiles.find((file) => file.path.endsWith(suffix))?.text ?? '';
  const files = Object.keys(result.metafile.inputs)
    .filter((path) => path !== '<stdin>' && !path.includes(':') && !path.includes('node_modules'))
    .map((path) => resolve(folder, path))
    .filter((path) => inside(root, path));
  return { code: text('.js'), map: text('.js.map'), files };
}
