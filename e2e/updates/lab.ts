import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const notes = join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'labstead/lab.json');
const environment = { PATH: process.env.PATH, HOME: process.env.HOME };

export const run = async (command: string, args: string[], input?: string) => {
  const child = execute(command, args, { maxBuffer: 2 ** 27, env: environment });
  child.child.stdin?.end(input ?? '');
  const { stdout } = await child.catch(({ message, stdout: said = '' }) => {
    throw new Error(`${message}\n${String(said).slice(-1500)}`);
  });
  return stdout.trim();
};
export const attempt = (command: string, args: string[], input?: string) => run(command, args, input).catch(() => '');

export const PARTS = ['docker', 'k3s', 'os', 'proxmox'] as const;
export type PartName = (typeof PARTS)[number];
export const MOCK = 'labstead-docker';
export const onMock = (...args: string[]) => run('docker', ['exec', MOCK, 'docker', ...args]);
export const inMock = (script: string, input?: string) =>
  run('docker', ['exec', '-i', MOCK, 'sh', '-c', script], input);

interface Place {
  address: string;
  port: number;
}
export interface LabNotes {
  docker?: { address: string; api: { tcp: string } };
  k3s?: { ready?: boolean; api: string; kubeconfig: string; tokens: { admin: string }; nodes: { name: string }[] };
  os?: { username: string; privateKey: string; machines: Record<string, Place> };
  proxmox?: { url: string; tokens: Record<'admin' | 'reader', { id: string; secret: string }> };
  git?: { url: string; networkUrl: string; username: string; token: string };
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
export const readLab = (): LabNotes => (existsSync(notes) ? JSON.parse(readFileSync(notes, 'utf8')) : {});
const doorOf = (part: PartName): string | undefined => {
  const { docker, k3s, proxmox, os } = readLab();
  if (part === 'docker') return docker?.api?.tcp;
  if (part === 'k3s') return k3s?.ready ? k3s.api : undefined;
  if (part === 'proxmox') return proxmox?.url;
  const [first] = Object.values(os?.machines ?? {});
  return first && `tcp://${first.address}:${first.port}`;
};

export const whyIdle = async (...parts: PartName[]): Promise<string> => {
  for (const part of parts) {
    const door = doorOf(part);
    const help = `Start it with "lab/lab up ${part}" and run this test again`;
    if (!door) return `The mock homelab part "${part}" was never started. ${help}`;
    const { hostname, port } = new URL(door);
    if (!(await answers(hostname, Number(port)))) return `The mock homelab part "${part}" does not answer. ${help}`;
  }
  return '';
};
