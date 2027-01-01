import { read } from './api.ts';
import type { ProxmoxLab } from './options.ts';
import { checkRights, missingRights, type Rights } from './rights.ts';
import type { StatusEntry } from './shapes.ts';
import { sshProblem, sshWorks } from './ssh.ts';

const mayDo: [name: string, right: string][] = [
  ['start', 'VM.PowerMgmt'],
  ['shutdown', 'VM.PowerMgmt'],
  ['reboot', 'VM.PowerMgmt'],
  ['powerOff', 'VM.PowerMgmt'],
  ['suspend', 'VM.PowerMgmt'],
  ['resume', 'VM.PowerMgmt'],
  ['move', 'VM.Migrate'],
  ['setup', 'VM.Config.Options'],
];

export async function testConnection(lab: ProxmoxLab) {
  const { version } = await read<{ version: string }>(lab, '/version');
  const rights = await read<Rights>(lab, '/access/permissions');
  checkRights(rights);
  const [status, ssh] = await Promise.all([
    read<StatusEntry[]>(lab, '/cluster/status').catch((): StatusEntry[] => []),
    sshWorks(lab),
  ]);
  const cluster = status.find((entry) => entry.type === 'cluster');
  const nodes = status.filter((entry) => entry.type === 'node');
  const has = (right: string) => Object.values(rights).some((here) => right in here);
  const cannot = mayDo.filter(([, right]) => !has(right)).map(([name]) => name);
  const missing = missingRights(rights);
  const problem = sshProblem();
  const about = [
    cannot.length > 0 ? 'Read only' : 'With control',
    ...(nodes.length > 1 ? [`${nodes.length} nodes`] : []),
    ...(missing.length > 0 ? [`without ${missing.join(' and ')}`] : []),
    ...(problem ? [`SSH fails: ${problem}`] : []),
  ].join(', ');
  return {
    name: cluster?.name ?? nodes[0]?.name ?? 'Proxmox VE',
    version,
    about,
    cannot: [...cannot, ...(ssh ? [] : ['updates', 'check', 'stopCheck', 'test'])],
  };
}
