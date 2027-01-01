import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { useHost } from './setup.ts';

const run = promisify(execFile);
const docker = async (...args: string[]) => (await run('docker', args)).stdout.trim();

function pipe(args: string[], input: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { stdio: ['pipe', 'ignore', 'inherit'] });
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`docker ${args[0]} failed`))));
    child.stdin.end(input);
  });
}

export async function startContainer(name: string, file: string, port: string, run: string[] = []) {
  const full = `labstead-host-${name}-${process.pid}`;
  await pipe(['build', '-q', '-t', full, '-'], file);
  await docker('rm', '-f', full).catch(() => {});
  await docker('run', '-d', '--name', full, '-p', `127.0.0.1::${port}`, ...run, full);
  const mapped = async (inside: string) =>
    Number((await docker('port', full, inside)).split('\n')[0]!.split(':').at(-1));
  return {
    port: await mapped(port),
    mapped,
    exec: (command: string, input = '') => pipe(['exec', '-i', full, 'sh', '-c', command], input),
    stop: async () => {
      await docker('rm', '-f', full);
      await docker('rmi', full).catch(() => {});
    },
  };
}

export async function withContainer<T>(
  name: string,
  file: string,
  port: string,
  use: (port: number) => Promise<T>,
): Promise<T> {
  const container = await startContainer(name, file, port);
  try {
    return await use(container.port);
  } finally {
    await container.stop();
  }
}

export const login = { user: 'alex', password: "pass 'word" };
export const people = `RUN adduser -D alex && echo "alex:pass 'word" | chpasswd`;

export async function reach(port: number, link: object = {}) {
  const ready = useHost({
    link: { via: 'ssh', address: `127.0.0.1:${port}`, fields: login, ...link },
    fields: login,
    secrets: ['password'],
  });
  for (let round = 0; ; round++) {
    try {
      await ready.call('ssh.run', ['true', {}]);
      return ready;
    } catch (error) {
      if (round > 40) throw error;
      await new Promise((go) => setTimeout(go, 100));
    }
  }
}
