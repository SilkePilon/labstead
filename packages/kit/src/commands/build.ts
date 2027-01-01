import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { buildAll } from '../build/all.ts';
import { bad, kilobytes, line, pluginsFolder, tell } from './print.ts';

export const usage = `pnpm plugin build [names] [--out dist/plugins] [--from own]

Bundles every plugin, or only the named ones, into <out>/<id>.json.`;

const origins = ['labstead', 'community', 'own'] as const;
const isOrigin = (text: string): text is (typeof origins)[number] => (origins as readonly string[]).includes(text);

export async function run(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { out: { type: 'string', default: 'dist/plugins' }, from: { type: 'string', default: 'labstead' } },
  });
  if (!isOrigin(values.from)) throw new TypeError(`--from is one of ${origins.join(', ')}`);
  const results = await buildAll(pluginsFolder(), resolve(values.out), { from: values.from, only: positionals });
  for (const { name, built, error } of results) {
    if (built) line(name.padEnd(24), kilobytes(built.code.length), kilobytes(gzipSync(built.code).length), 'gzip');
    else bad(name.padEnd(24), tell(error));
  }
  const failed = results.filter((result) => result.error !== undefined).length;
  line(`${results.length - failed} of ${results.length} built into ${values.out}`);
  return failed === 0 ? 0 : 1;
}
