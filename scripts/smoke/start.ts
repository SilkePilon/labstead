import { type ChildProcessByStdio, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Readable } from 'node:stream';
import { inRoot, Missing } from '../lib/paths.ts';
import { freePair } from '../lib/ports.ts';
import { run } from '../lib/run.ts';

export interface Memory {
  used: number;
  cached: number;
}
export interface Target {
  address: string;
  ready(ms: number): Promise<void>;
  memory(): Promise<Memory>;
  stop(): Promise<{ code: number | null; ms: number; log: string }>;
}

const waitFor = async (address: string, ms: number, alive: () => Promise<boolean>) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const answer = await fetch(`${address}/health`, { signal: AbortSignal.timeout(5000) }).catch(() => undefined);
    if (answer?.ok) return;
    if (!(await alive())) throw new Error('It stopped while starting');
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error(`No answer from ${address}/health after ${ms / 1000} seconds`);
};

const follow = (child: ChildProcessByStdio<null, Readable, Readable>) => {
  let log = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', (text: string) => {
      log += text;
    });
  }
  const ended = new Promise<number | null>((done) => child.on('exit', done));
  return { ended, running: () => child.exitCode === null, log: () => log };
};
const inTime = async (ended: Promise<number | null>, late: () => void) => {
  const start = performance.now();
  const timer = setTimeout(late, 20_000);
  const code = await ended;
  clearTimeout(timer);
  return { code, ms: performance.now() - start };
};

export const startBuild = async (): Promise<Target> => {
  const main = inRoot('dist/main.js');
  if (!existsSync(main)) throw new Missing('dist/main.js is missing. Run "pnpm build" first');
  const port = await freePair(7600);
  const data = await mkdtemp(join(tmpdir(), 'labstead-smoke-'));
  const child = spawn('node', [main], {
    env: { ...process.env, LABSTEAD_PORT: String(port), LABSTEAD_DATA: data, LABSTEAD_DEMO: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const { ended, running, log } = follow(child);
  const address = `http://127.0.0.1:${port}`;
  return {
    address,
    ready: (ms) => waitFor(address, ms, async () => running()),
    async memory() {
      const status = await readFile(`/proc/${child.pid}/status`, 'utf8');
      const field = (name: string) => Number(new RegExp(`${name}:\\s+(\\d+)`).exec(status)?.[1] ?? 0) * 1024;
      return { used: field('RssAnon'), cached: field('RssFile') };
    },
    async stop() {
      child.kill('SIGTERM');
      const end = await inTime(ended, () => child.kill('SIGKILL'));
      await rm(data, { recursive: true, force: true });
      return { ...end, log: log() };
    },
  };
};

export const startImage = async (image: string, options: { memory: number; emulator?: string }): Promise<Target> => {
  const name = `labstead-smoke-${process.pid}`;
  const limit = String(options.memory);
  const { emulator } = options;
  const port = await freePair(7600);
  const child = spawn(
    'docker',
    [
      ...['run', '--rm', '--name', name, '--publish', `127.0.0.1:${port}:7456`, '--env', 'LABSTEAD_DEMO=1'],
      ...['--memory', limit, '--memory-swap', limit, '--cpus', '1'],
      ...['--read-only', '--tmpfs', '/tmp', '--tmpfs', '/data', '--security-opt', 'no-new-privileges:true'],
      ...['--cap-drop', 'ALL', '--cap-add', 'CHOWN', '--cap-add', 'SETGID', '--cap-add', 'SETUID'],
      ...(emulator ? ['--volume', `${resolve(emulator)}:/emulator:ro`, '--entrypoint', '/emulator'] : []),
      ...['--no-healthcheck', image],
      ...(emulator ? ['/bin/sh', '/usr/local/bin/labstead', 'start'] : []),
    ],
    { stdio: ['ignore', 'pipe', 'pipe'], detached: true },
  );
  const { ended, running, log } = follow(child);
  const address = `http://127.0.0.1:${port}`;
  return {
    address,
    ready: (ms) => waitFor(address, ms, async () => running()),
    async memory() {
      if (!running()) {
        throw new Error(child.exitCode === 137 ? 'It was stopped because the memory was full' : 'It stopped by itself');
      }
      const read = [...(emulator ? ['/emulator'] : []), '/bin/cat', '/sys/fs/cgroup/memory.stat'];
      const text = await run('docker', ['exec', name, ...read]);
      const field = (wanted: string) => Number(new RegExp(`^${wanted} (\\d+)`, 'm').exec(text)?.[1] ?? 0);
      const cached = field('inactive_file') + field('active_file');
      return { used: field('anon') + field('kernel') + field('shmem'), cached };
    },
    async stop() {
      if (running()) await run('docker', ['stop', '--timeout', '15', name]);
      return { ...(await inTime(ended, () => child.kill('SIGKILL'))), log: log() };
    },
  };
};
