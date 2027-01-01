import { command } from './commands.ts';
import { readConfig, unknownNames } from './config.ts';
import { createLog } from './log.ts';
import { modules, parts } from './parts.ts';
import { StartFault } from './problem.ts';
import { product } from './product.ts';
import { start } from './start.ts';

const fail = (error: unknown) => {
  const text =
    error instanceof StartFault
      ? error.message
      : error instanceof Error
        ? (error.stack ?? error.message)
        : String(error);
  process.stderr.write(`${text}\n`);
  process.exit(1);
};

const serve = async () => {
  const config = readConfig(process.env);
  const log = createLog(config.logLevel)('start');
  log.info(`${product.name} ${config.version}`, { data: config.data, node: process.versions.node });
  for (const name of unknownNames(process.env)) log.warn(`${name} is not a setting and is ignored`);
  process.on('unhandledRejection', (error) => log.error('Something failed without being handled', { error }));
  process.on('uncaughtException', (error) => {
    log.error('The server stops because of a fault', { error });
    process.exit(1);
  });
  const running = await start(config, parts, modules);
  const leave = async (signal: string) => {
    log.info('Stopping', { signal });
    await running.stop();
    process.exit(0);
  };
  process.once('SIGTERM', leave);
  process.once('SIGINT', leave);
};

try {
  if (!(await command(process.argv.slice(2), () => readConfig(process.env)))) await serve();
} catch (error) {
  fail(error);
}
