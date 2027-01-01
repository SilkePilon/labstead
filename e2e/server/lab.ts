import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { type AddressInfo, connect, createServer, type Socket } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const notes = join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'labstead/lab.json');
const ENGINE = 'labstead-docker';
const IMAGE = 'public.ecr.aws/docker/library/busybox:1.38';

export interface Lab {
  api: { host: string; port: number };
  address: string;
}
const answers = (host: string, port: number) =>
  new Promise<boolean>((done) => {
    const socket = connect({ host, port, timeout: 2000 });
    const finish = (yes: boolean) => {
      socket.destroy();
      done(yes);
    };
    socket.on('connect', () => finish(true));
    socket.on('error', () => finish(false));
    socket.on('timeout', () => finish(false));
  });

export const findLab = async (): Promise<Lab | string> => {
  const help = 'Start it with "lab/lab up docker" and run this test again';
  if (!existsSync(notes)) return `The mock homelab was never started. ${help}`;
  const { docker } = JSON.parse(readFileSync(notes, 'utf8'));
  if (!docker?.api?.tcp) return `The mock Docker host is not set up. ${help}`;
  const { hostname: host, port } = new URL(docker.api.tcp);
  if (!(await answers(host, Number(port)))) return `The mock Docker host does not answer. ${help}`;
  return { api: { host, port: Number(port) }, address: docker.address };
};

export const onHost = async (...args: string[]) =>
  (await run('docker', ['exec', ENGINE, 'docker', ...args])).stdout.trim();

export const createApps = (group: string) => {
  const nameOf = (name: string) => `labstead-chain-${group}-${name}`;
  return {
    nameOf,
    run: (name: string, script: string, options: string[] = []) =>
      onHost('run', '-d', '--name', nameOf(name), ...options, IMAGE, 'sh', '-c', script),
    async clear() {
      const ids = await onHost('ps', '-aq', '--filter', `name=^/${nameOf('')}`);
      if (ids) await onHost('rm', '-f', '-v', ...ids.split('\n'));
    },
  };
};

export interface Cable {
  port: number;
  cut(): void;
  plug(): void;
  close(): Promise<void>;
}
export const layCable = async ({ host, port }: Lab['api']): Promise<Cable> => {
  const open = new Set<Socket>();
  let whole = true;
  const server = createServer((near) => {
    if (!whole) return near.destroy();
    const far = connect({ host, port });
    for (const [one, other] of [
      [near, far],
      [far, near],
    ] as const) {
      open.add(one);
      one.pipe(other);
      one.on('error', () => other.destroy());
      one.on('close', () => {
        open.delete(one);
        other.destroy();
      });
    }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const cut = () => {
    whole = false;
    for (const socket of open) socket.destroy();
  };
  return {
    port: (server.address() as AddressInfo).port,
    cut,
    plug: () => {
      whole = true;
    },
    close: () => {
      cut();
      return new Promise((done) => server.close(() => done()));
    },
  };
};
