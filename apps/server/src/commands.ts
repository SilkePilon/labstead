import { existsSync } from 'node:fs';
import { enterPath } from '@labstead/protocol';
import { createAccountStore } from './access/store.ts';
import { addAuthTables } from './auth/index.ts';
import { createTickets } from './auth/tickets.ts';
import type { Config } from './config.ts';
import { dbPath, openDb } from './db/index.ts';
import { messageOf, StartFault } from './problem.ts';
import { product } from './product.ts';

const say = (text: string) => process.stdout.write(`${text}\n`);

const resetLogin = (config: Config, name: string | undefined) => {
  const path = dbPath(config.data, false);
  if (!existsSync(path)) throw new StartFault(`There is no data in ${config.data}. Check LABSTEAD_DATA`);
  const db = openDb(path);
  try {
    addAuthTables(db);
    const people = createAccountStore(db)
      .list()
      .filter((account) => account.kind === 'user' && account.ready);
    const account = name
      ? people.find((one) => one.name.toLowerCase() === name.toLowerCase())
      : people.find((one) => one.level === 'owner');
    if (!account) {
      const known = people.map((one) => one.name).join(', ');
      throw new StartFault(
        name
          ? `There is no account called ${name}. Accounts: ${known || 'none'}`
          : 'This site has no owner yet. Open the site to create one',
      );
    }
    const { code } = createTickets(db).make(account.id, 'return');
    say(`Login code for ${account.name}: ${code}`);
    say(`Open this address within 1 hour: ${config.url ?? `http://localhost:${config.port}`}${enterPath(code)}`);
    say('It asks for a new passkey or password. The code works once.');
  } finally {
    db.close();
  }
};
const health = async (config: Config) => {
  const host = config.host === '::' || config.host === '0.0.0.0' ? '127.0.0.1' : config.host;
  const answer = await fetch(`http://${host.includes(':') ? `[${host}]` : host}:${config.port}/health`, {
    signal: AbortSignal.timeout(4000),
  }).catch((error) => {
    throw new StartFault(`No answer from the server (${messageOf(error.cause ?? error)})`);
  });
  if (!answer.ok) throw new StartFault(`The server answered ${answer.status}`);
  say('Healthy');
};
const help = `${product.name} ${product.version}

  ${product.id}                       Start the server
  ${product.id} reset-login [name]    Make a login code for the owner, or for someone else
  ${product.id} health                Check if the server answers
  ${product.id} version               Show the version`;

export const command = async (args: string[], config: () => Config): Promise<boolean> => {
  const [name, ...rest] = args;
  if (!name || name === 'start') return false;
  if (name === 'reset-login') resetLogin(config(), rest.join(' ') || undefined);
  else if (name === 'health') await health(config());
  else if (name === 'version' || name === '--version') say(product.version);
  else if (name === 'help' || name === '--help') say(help);
  else throw new StartFault(`The command ${name} does not exist.\n\n${help}`);
  return true;
};
