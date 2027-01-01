import { HostError, type RunChunk, type RunOptions, type RunResult } from '@labstead/sdk';
import { memory } from './memory.ts';
import type { ProxmoxLab } from './options.ts';

type Access = 'works' | 'none' | 'fails';
const TRY_AGAIN = 5 * 60_000;
const AS_ROOT: RunOptions = { root: true };

let probe: { at: number; access: Promise<Access> } | undefined;
let problem: string | undefined;

async function tryAccess(lab: ProxmoxLab): Promise<Access> {
  try {
    const { code, err } = await lab.ssh.run('pveversion', { ...AS_ROOT, timeout: '15s' });
    problem = code === 0 ? undefined : err.trim() || 'The commands of Proxmox VE are missing there';
  } catch (error) {
    if (error instanceof HostError && error.code === 'input') {
      problem = undefined;
      return 'none';
    }
    problem = error instanceof Error ? error.message : String(error);
  }
  return problem === undefined ? 'works' : 'fails';
}

export async function sshWorks(lab: ProxmoxLab): Promise<boolean> {
  const known = await probe?.access;
  if (!probe || (known === 'fails' && Date.now() - probe.at > TRY_AGAIN))
    probe = { at: Date.now(), access: tryAccess(lab) };
  return (await probe.access) === 'works';
}
export const sshProblem = () => problem;

export async function needSsh(lab: ProxmoxLab, what: string): Promise<void> {
  if (await sshWorks(lab)) return;
  throw new HostError('denied', problem ?? `${what} needs SSH access to Proxmox VE. Add an SSH key to this connection`);
}

export const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

export function onNode(node: string, command: string, terminal = false): string {
  const address = memory.members.find(({ name }) => name === node)?.ip ?? node;
  const hosts = `/etc/pve/nodes/${node}/ssh_known_hosts`;
  return [
    `if [ "$(hostname -s)" = ${quote(node)} ]; then ${command}; else`,
    `known=; [ -f ${hosts} ] && known="-o UserKnownHostsFile=${hosts} -o GlobalKnownHostsFile=none";`,
    `ssh -e none ${terminal ? '-t' : '-T'} -o BatchMode=yes -o ConnectTimeout=10 -o HostKeyAlias=${quote(node)} $known`,
    `root@${address} ${quote(command)}; fi`,
  ].join(' ');
}

export const sshRun = (lab: ProxmoxLab, node: string, command: string, options: RunOptions = {}): Promise<RunResult> =>
  lab.ssh.run(onNode(node, command), { ...options, ...AS_ROOT });

export const sshStream = (
  lab: ProxmoxLab,
  node: string,
  command: string,
  options: RunOptions = {},
): AsyncIterable<RunChunk> => lab.ssh.stream(onNode(node, command), { ...options, ...AS_ROOT });
