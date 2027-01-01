import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inRoot } from '../lib/paths.ts';
import { freePair } from '../lib/ports.ts';

export interface Running {
  address: string;
  stop(): Promise<void>;
}

const clock = pathToFileURL(inRoot('scripts/shots/server-clock.js')).href;

const launch = async (args: string[], env: Record<string, string>, port: number, path: string): Promise<Running> => {
  const child = spawn('node', ['--import', clock, ...args], {
    cwd: inRoot('apps/web'),
    env: { ...process.env, ...env },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const ended = new Promise<void>((done) => child.on('exit', () => done()));
  process.once('exit', () => child.kill('SIGKILL'));
  const address = `http://127.0.0.1:${port}`;
  const end = Date.now() + 60_000;
  while (child.exitCode === null && Date.now() < end) {
    const answer = await fetch(address + path, { signal: AbortSignal.timeout(5000) }).catch(() => undefined);
    if (answer?.ok)
      return {
        address,
        async stop() {
          child.kill('SIGTERM');
          await ended;
        },
      };
    await new Promise((done) => setTimeout(done, 200));
  }
  child.kill('SIGKILL');
  throw new Error(`${args[0]} did not start`);
};

const call = async <Answer>(address: string, name: string, input: object): Promise<Answer> => {
  const answer = await fetch(`${address}/api/call/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!answer.ok) throw new Error(`${name} answered ${answer.status} ${await answer.text()}`);
  return (await answer.json()) as Answer;
};
const makePages = async (address: string) => {
  const end = Date.now() + 30_000;
  for (let before = ''; Date.now() < end; ) {
    const pages = await call<{ id: string; widgets: number }[]>(address, 'setup.pages', {});
    const now = JSON.stringify(pages);
    if (pages.length > 1 && now === before)
      return void (await call(address, 'setup.finish', { pages: pages.map(({ id }) => id) }));
    before = now;
    await new Promise((done) => setTimeout(done, 1500));
  }
  throw new Error('The demo has no pages');
};

export const startDemo = async (folder: string, time: number): Promise<Running> => {
  const port = await freePair(7900);
  const data = await mkdtemp(join(tmpdir(), 'labstead-shots-'));
  const running = await launch(
    [join(folder, 'main.js')],
    {
      SHOT_TIME: String(time),
      LABSTEAD_PORT: String(port),
      LABSTEAD_DATA: data,
      LABSTEAD_DEMO: '1',
      LABSTEAD_LOG: 'error',
      TZ: 'Europe/Amsterdam',
    },
    port,
    '/health',
  );
  await makePages(running.address);
  return {
    address: running.address,
    async stop() {
      await running.stop();
      await rm(data, { recursive: true, force: true });
    },
  };
};

const startMade =
  (state: string) =>
  async (folder: string, time: number): Promise<Running> => {
    const port = await freePair(7900);
    return launch(
      ['dev/server.ts', '--port', String(port), '--state', state, '--still'],
      { SHOT_TIME: String(time), DIST: relative(inRoot('apps/web'), join(folder, 'apps/web/out')) },
      port,
      '/',
    );
  };
export const startSetup = startMade('setup');
export const startScripted = startMade('ready');
