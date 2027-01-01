import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { listPlugins } from '../build/all.ts';
import { createBuilder } from '../build/index.ts';
import { checkBuilt, type Problem } from '../check/index.ts';
import { bad, good, line, look, pathOf, pluginsFolder, tell, title } from './print.ts';

export const usage = `pnpm plugin check [names] [--links] [--strict]

Checks the rules every plugin has to follow before it gets in the catalog.

  --links    Also open every link to documentation
  --strict   Warnings count as mistakes too`;

const print = ({ level, where, text, fix }: Problem) => {
  (level === 'error' ? bad : look)(`  ${where}: ${text}`);
  if (fix) line(`    ${fix}`);
};

export async function run(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { links: { type: 'boolean', default: false }, strict: { type: 'boolean', default: false } },
  });
  const names = positionals.length > 0 ? positionals : await listPlugins(pluginsFolder());
  const builder = createBuilder();
  const results = await Promise.all(
    names.map(async (name) => {
      const path = positionals.length > 0 ? pathOf(name) : join(pluginsFolder(), name);
      try {
        return { name, problems: await checkBuilt(await builder.build(path), path, { links: values.links }) };
      } catch (error) {
        return { name, problems: [{ level: 'error', where: 'build', text: tell(error) } satisfies Problem] };
      }
    }),
  );
  await builder.close();
  let failed = 0;
  for (const { name, problems } of results) {
    const wrong = problems.filter(({ level }) => level === 'error' || values.strict).length;
    if (wrong > 0) failed++;
    if (problems.length === 0) {
      good(`${name} is fine`);
      continue;
    }
    title(`${name}  ${wrong} to fix, ${problems.length - wrong} to look at`);
    for (const problem of problems.toSorted((a, b) => a.level.localeCompare(b.level))) print(problem);
  }
  line(`${results.length - failed} of ${results.length} plugins pass`);
  return failed === 0 ? 0 : 1;
}
