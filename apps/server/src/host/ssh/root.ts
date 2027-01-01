import { randomUUID } from 'node:crypto';
import { HostError } from '@labstead/sdk/runtime';
import type { SshLine } from './line.ts';
import { quote } from './quote.ts';

export type RootWay = 'root' | 'sudo' | 'doas' | 'sudo-password' | 'doas-password' | 'none';
export interface Plan {
  command: string;
  terminal: boolean;
  gate?: { started: string; asks: RegExp; password: string };
}

const probe = `sh -c ${quote(
  [
    'has() { command -v "$1" >/dev/null 2>&1; }',
    'if [ "$(id -u)" = 0 ]; then echo root',
    'elif has sudo && sudo -n true >/dev/null 2>&1; then echo sudo',
    'elif has doas && doas -n true >/dev/null 2>&1; then echo doas',
    'elif has sudo; then echo sudo-password',
    'elif has doas; then echo doas-password',
    'else echo none; fi',
  ].join('\n'),
)}`;
const ways: RootWay[] = ['root', 'sudo', 'doas', 'sudo-password', 'doas-password'];

async function findWay(line: SshLine, signal: AbortSignal): Promise<RootWay> {
  const channel = await line.exec(probe, signal);
  channel.stderr.resume();
  let text = '';
  for await (const chunk of channel) text += chunk;
  const said = text.trim().split('\n').at(-1);
  return ways.find((way) => way === said) ?? 'none';
}

export async function planRoot(line: SshLine, script: string, signal: AbortSignal): Promise<Plan> {
  line.rootWay ??= findWay(line, signal).catch((error) => {
    line.rootWay = undefined;
    throw error;
  });
  const way = await line.rootWay;
  const shell = (text: string) => `sh -c ${quote(text)}`;
  if (way === 'root') return { command: shell(script), terminal: false };
  if (way === 'sudo' || way === 'doas') return { command: `${way} -n ${shell(script)}`, terminal: false };
  const password = line.login.rootPassword;
  if (way === 'none' || !password) {
    line.rootWay = undefined;
    throw new HostError('denied', `${line.name}: ${line.login.user} cannot become root there`);
  }
  const started = `started-${randomUUID()}`;
  const ask = `password-${randomUUID()}`;
  if (way === 'sudo-password') {
    const inner = `printf %s ${started} >&2; ${script}`;
    return {
      command: `LC_ALL=C sudo -S -p ${ask} ${shell(inner)}`,
      terminal: false,
      gate: { started, asks: new RegExp(`${ask}[^\\n]{0,40}`), password },
    };
  }
  const inner = `stty -echo -opost 2>/dev/null; printf %s ${started}; ${script}`;
  return { command: `doas ${shell(inner)}`, terminal: true, gate: { started, asks: /password: ?$/i, password } };
}
