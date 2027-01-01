import { relative } from 'node:path';
import { parseArgs } from 'node:util';
import { KitError } from '../error.ts';
import { createPlugin } from '../new/index.ts';
import { line, pluginsFolder, title } from './print.ts';

export const usage = `pnpm plugin new <id> [--name "My service"] [--file] [--in folder]

Creates a plugin that already works, with a README and tests.

  --name   The name people see. Made from the id when left out
  --file   One YAML file without code, for services with simple JSON answers
  --in     Another folder than plugins/`;

export async function run(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { name: { type: 'string' }, file: { type: 'boolean', default: false }, in: { type: 'string' } },
  });
  const [id] = positionals;
  if (id === undefined) throw new KitError('The plugin needs an id', 'For example: pnpm plugin new jellyfin');
  const files = await createPlugin({
    id,
    ...(values.name === undefined ? {} : { name: values.name }),
    into: values.in ?? pluginsFolder(),
    type: values.file ? 'file' : 'code',
  });
  for (const file of files) line(relative(process.cwd(), file));
  title('\nNext');
  line(`  pnpm plugin try ${id} --field address=http://... --field key=... --watch`);
  line(`  pnpm plugin check ${id}`);
  return 0;
}
