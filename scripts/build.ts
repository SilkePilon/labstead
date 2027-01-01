import { existsSync, readdirSync } from 'node:fs';
import { cp, mkdir, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { buildSandbox, buildServer, runSelfCheck } from './build/server.ts';
import { buildSite } from './build/site.ts';
import { reportSizes } from './build/sizes.ts';
import { inRoot, Missing, need, shortPath } from './lib/paths.ts';
import { line, paint, seconds } from './lib/print.ts';
import { Failed, run } from './lib/run.ts';

const usage = `pnpm build [--out dist] [--no-types] [--only server,sandbox,plugins,site]

Builds everything into one folder that runs with "node dist/main.js".`;

const { values } = parseArgs({
  allowNegative: true,
  options: {
    out: { type: 'string', default: inRoot('dist') },
    types: { type: 'boolean', default: true },
    only: { type: 'string' },
    help: { type: 'boolean', default: false },
  },
});
if (values.help) {
  line(usage);
  process.exit(0);
}

const out = resolve(values.out);
const built = /^(main\.js|package\.json|node_modules|plugins|apps|store|part-.+\.js)$/;
const strange = existsSync(out) ? readdirSync(out).filter((name) => !built.test(name)) : [];
if (strange.length > 0) {
  line(
    `${shortPath(out)} holds ${strange.slice(0, 3).join(', ')}, which is not from a build. Choose another folder with --out.`,
  );
  process.exit(2);
}
const draft = `${out}.${process.pid}`;

const copyStore = async () => {
  if (existsSync(inRoot('store'))) await cp(inRoot('store'), join(draft, 'store'), { recursive: true });
};
const buildPlugins = async () => {
  need('packages/kit/src/cli.ts', 'plugin build');
  await run('node', [inRoot('packages/kit/src/cli.ts'), 'build', '--out', join(draft, 'plugins')]);
};
const parts: Record<string, () => Promise<unknown>> = {
  server: () => buildServer(draft),
  sandbox: () => buildSandbox(draft),
  plugins: buildPlugins,
  site: () => buildSite(draft),
  store: copyStore,
};
const wanted = values.only?.split(',') ?? Object.keys(parts);
const unknown = wanted.filter((name) => !(name in parts));
if (unknown.length > 0) {
  line(`There is no part "${unknown.join(', ')}". Choose from ${Object.keys(parts).join(', ')}.`);
  process.exit(2);
}
const jobs = wanted.map((name): [string, () => Promise<unknown>] => [name, parts[name]!]);
if (values.types && !values.only) jobs.unshift(['types', () => run('pnpm', ['run', 'typecheck'])]);

const attempt = async ([name, work]: [string, () => Promise<unknown>]) => {
  const start = performance.now();
  try {
    await work();
    line(`${paint('green', 'done')}    ${name.padEnd(8)} ${seconds(performance.now() - start)}`);
    return true;
  } catch (error) {
    const word = error instanceof Missing ? paint('yellow', 'missing') : paint('red', 'failed ');
    line(`${word} ${name.padEnd(8)} ${error instanceof Error ? error.message : error}`);
    if (error instanceof Failed) line(error.output.trim().split('\n').slice(-60).join('\n'));
    return false;
  }
};

const start = performance.now();
await rm(draft, { recursive: true, force: true });
await mkdir(draft, { recursive: true });
const results = await Promise.all(jobs.map(attempt));
if (wanted.includes('server') && !results.includes(false)) {
  if (!wanted.includes('sandbox')) await buildSandbox(draft);
  results.push(await attempt(['check', () => runSelfCheck(draft)]));
}
if (results.includes(false)) {
  await rm(draft, { recursive: true, force: true });
  line(`\nNothing was written to ${shortPath(out)}.`);
  process.exit(1);
}
if (values.only && existsSync(out)) {
  if (wanted.includes('server')) {
    for (const name of readdirSync(out)) if (/^part-.+\.js$/.test(name)) await rm(join(out, name));
  }
  await cp(draft, out, { recursive: true });
  await rm(draft, { recursive: true, force: true });
} else {
  await rm(out, { recursive: true, force: true });
  await rename(draft, out);
}
line();
await reportSizes(out);
line(
  `\n${shortPath(out)} is ready after ${seconds(performance.now() - start)}. Start it with "node ${shortPath(out)}/main.js".`,
);
