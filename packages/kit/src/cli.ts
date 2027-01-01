#!/usr/bin/env node
import { bad, line, tell } from './commands/print.ts';

interface Command {
  usage: string;
  run(args: string[]): Promise<number>;
}

const commands: Record<string, () => Promise<Command>> = {
  build: () => import('./commands/build.ts'),
  check: () => import('./commands/check.ts'),
  new: () => import('./commands/new.ts'),
  try: () => import('./commands/try.ts'),
};

const usage = `pnpm plugin <command>

  new     Create a plugin that already works
  try     Run one plugin against a real address
  check   Check the rules for the catalog
  build   Bundle plugins into dist/plugins

pnpm plugin <command> --help tells more.`;

const [name = '', ...args] = process.argv.slice(2);
const load = commands[name];
if (!load) {
  line(usage);
  process.exit(name === '' || name === '--help' ? 0 : 2);
}
const command = await load();
if (args.includes('--help')) {
  line(command.usage);
  process.exit(0);
}
try {
  process.exit(await command.run(args));
} catch (error) {
  bad(tell(error));
  process.exit(1);
}
