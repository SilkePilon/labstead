import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { type Started, say, start } from './dev/process.ts';
import { inRoot, Missing, need, shortPath } from './lib/paths.ts';
import { answers, freePair, isFree } from './lib/ports.ts';
import { line, paint } from './lib/print.ts';

const usage = `pnpm dev [--port 7456] [--data .data/dev] [--demo] [--no-site] [--no-server]

Starts the server on the port and the site on the next one, both with reload.
Without --port it takes the first free pair from 7456. Every port has its own
data folder, so several people can work at the same time.`;

const { values } = parseArgs({
  allowNegative: true,
  options: {
    port: { type: 'string' },
    data: { type: 'string' },
    demo: { type: 'boolean', default: false },
    site: { type: 'boolean', default: true },
    server: { type: 'boolean', default: true },
    help: { type: 'boolean', default: false },
  },
});
if (values.help) {
  line(usage);
  process.exit(0);
}

const choosePort = async () => {
  if (!values.port) return freePair(7456);
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 1 || port > 65534) throw new Error(`"${values.port}" is not a port`);
  const needed = [...(values.server ? [port] : []), ...(values.site ? [port + 1] : [])];
  const taken = (await Promise.all(needed.map(async (one) => ((await isFree(one)) ? [] : [one])))).flat();
  if (taken.length > 0) throw new Error(`Port ${taken.join(' and ')} is in use. Choose another one with --port`);
  return port;
};

const running: Started[] = [];
let stopping = false;
const stopAll = async (code: number) => {
  if (stopping) return;
  stopping = true;
  await Promise.all(running.map((one) => one.stop()));
  process.exit(code);
};
for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(name, () => void stopAll(0));

const watchEnd = (one: Started) =>
  void one.ended.then((code) => {
    if (stopping) return;
    say(one.name, 'red', `ended with ${code ?? 'a signal'}, stopping the rest`);
    void stopAll(1);
  });

const ready = async (port: number) => {
  const end = Date.now() + 60_000;
  while (!stopping && Date.now() < end) {
    if (await answers(port)) return true;
    await new Promise((done) => setTimeout(done, 200));
  }
  return false;
};

try {
  const port = await choosePort();
  const folder = `${values.demo ? 'demo' : 'dev'}${port === 7456 ? '' : `-${port}`}`;
  const data = resolve(values.data ?? inRoot('.data', folder));
  await mkdir(data, { recursive: true });

  if (values.server) {
    need('apps/server/src/main.ts', 'server');
    running.push(
      start('server', 'cyan', ['node', '--watch', '--watch-preserve-output', 'src/main.ts'], {
        cwd: inRoot('apps/server'),
        env: {
          LABSTEAD_PORT: String(port),
          LABSTEAD_DATA: data,
          LABSTEAD_DEMO: values.demo ? '1' : '0',
          NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --disable-warning=ExperimentalWarning`.trim(),
        },
      }),
    );
  }
  if (values.site) {
    need('apps/web/src/app', 'site');
    const next = inRoot('apps/web/node_modules/next/dist/bin/next');
    if (!existsSync(next)) throw new Missing('Next.js is not installed. Run "pnpm install" first');
    running.push(
      start('site', 'magenta', ['node', next, 'dev', '--port', String(port + 1)], {
        cwd: inRoot('apps/web'),
        env: { LABSTEAD_SERVER: `http://127.0.0.1:${port}`, NEXT_TELEMETRY_DISABLED: '1' },
      }),
    );
  }
  for (const one of running) watchEnd(one);

  const open = values.site ? port + 1 : port;
  if (await ready(open)) {
    line();
    line(`  Site    ${paint('bold', `http://localhost:${open}`)}`);
    if (values.server) line(`  Server  http://localhost:${port}`);
    line(`  Data    ${shortPath(data)}`);
    line();
  }
} catch (error) {
  line(paint('red', error instanceof Error ? error.message : String(error)));
  await stopAll(1);
}
