import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import { type BuildOptions, build, type Metafile, type Plugin } from 'esbuild';
import { inRoot, need, root } from '../lib/paths.ts';
import { run } from '../lib/run.ts';
import { checkLazyNames, lazyCommonJs } from './lazy.ts';

const ownFolders = /^(apps\/server|packages\/(sdk|protocol|kit)|plugins)\//;

const keepPlaces: Plugin = {
  name: 'keep-places',
  setup(context) {
    context.onLoad({ filter: /\.ts$/ }, async ({ path }) => {
      if (!ownFolders.test(relative(root, path)) || path.includes('node_modules')) return undefined;
      const source = await readFile(path, 'utf8');
      if (!/import\.meta\.(url|dirname|filename)/.test(source)) return undefined;
      const place = relative(root, path).replace(/\.ts$/, '.js');
      const url = (at: string) => `new URL(${JSON.stringify(`./${at}`)}, import.meta.url)`;
      const file = (at: string) => `process.getBuiltinModule('node:url').fileURLToPath(${url(at)})`;
      const contents = source.replace(/import\.meta\.(url|dirname|filename)/g, (_, name: string) => {
        if (name === 'url') return `${url(place)}.href`;
        return file(name === 'dirname' ? dirname(place) : place);
      });
      return { contents, loader: 'ts' };
    });
  },
};

const requireForOldPackages = `import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);`;

const shared: BuildOptions = {
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node26',
  external: ['@labstead/sandbox', 'esbuild', 'cpu-features', '*.node'],
  define: { 'process.env.NODE_ENV': '"production"' },
  banner: { js: requireForOldPackages },
  minifySyntax: true,
  minifyWhitespace: true,
  legalComments: 'none',
  logLevel: 'error',
  plugins: [keepPlaces, lazyCommonJs],
};

const selfCheck = 'self-check';
const onlyForCheck = 'only-for-check.json';

const partsOf = ({ outputs }: Metafile, entry: string) => {
  const byName = new Map(Object.entries(outputs).map(([path, output]) => [basename(path), output]));
  const seen = new Set<string>();
  const visit = (name: string) => {
    const output = byName.get(name);
    if (!output || seen.has(name)) return;
    seen.add(name);
    for (const { path } of output.imports) visit(basename(path));
  };
  visit(entry);
  return { all: [...byName.keys()], seen };
};

export const runSelfCheck = async (out: string) => {
  const args = ['--disable-warning=ExperimentalWarning', join(out, `${selfCheck}.js`)];
  await run('node', args, { timeoutMs: 60_000 });
  const list = join(out, onlyForCheck);
  const names = JSON.parse(await readFile(list, 'utf8')) as string[];
  await Promise.all([list, ...names.map((name) => join(out, name))].map((path) => rm(path)));
};

export const buildServer = async (out: string) => {
  const main = need('apps/server/src/main.ts', 'server');
  const { metafile } = await build({
    ...shared,
    metafile: true,
    absWorkingDir: inRoot('apps/server'),
    entryPoints: { main, [selfCheck]: need('apps/server/test/built/main.ts', 'self-check') },
    outdir: out,
    splitting: true,
    chunkNames: 'part-[name]-[hash]',
  });
  await checkLazyNames(out, metafile);
  const { all, seen } = partsOf(metafile, 'main.js');
  await writeFile(join(out, onlyForCheck), JSON.stringify(all.filter((name) => !seen.has(name))));
  await buildKit(out);
  await writeFile(join(out, 'package.json'), `${JSON.stringify({ type: 'module', private: true })}\n`);
};

const buildKit = async (out: string) => {
  const entry = need('packages/kit/src/ready/index.ts', 'support for plugins in one file');
  const folder = join(out, 'node_modules/@labstead/kit');
  await build({ ...shared, entryPoints: { ready: entry }, outdir: folder });
  const manifest = { name: '@labstead/kit', type: 'module', exports: { './ready': './ready.js' } };
  await writeFile(join(folder, 'package.json'), `${JSON.stringify(manifest)}\n`);
};

export const buildSandbox = async (out: string) => {
  const from = need('packages/sandbox/package.json', 'sandbox');
  const folder = join(out, 'node_modules/@labstead/sandbox');
  await run('pnpm', [
    ...['--filter', '@labstead/sandbox', 'exec', 'tsc', '-p', 'tsconfig.build.json'],
    ...['--outDir', join(folder, 'dist'), '--declaration', 'false'],
  ]);
  const { name, version, license } = JSON.parse(await readFile(from, 'utf8')) as Record<string, string>;
  const manifest = { name, version, license, type: 'module', exports: './dist/index.js' };
  await writeFile(join(folder, 'package.json'), `${JSON.stringify(manifest)}\n`);
  await copyPackage(inRoot('packages/sandbox/node_modules/quickjs-wasi'), join(out, 'node_modules/quickjs-wasi'));
};

const copyPackage = async (from: string, to: string) => {
  await mkdir(dirname(to), { recursive: true });
  await cp(from, to, {
    recursive: true,
    dereference: true,
    filter: (path) => !/\.(md|map|d\.ts)$|[\\/]node_modules[\\/]quickjs-wasi[\\/]node_modules/.test(path),
  });
};
