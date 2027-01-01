import type { Draft, issue, machine, platform } from '@labstead/sdk';
import { readIfAllowed } from './api.ts';
import { loadBasics } from './basics.ts';
import { bootOf, memory, ratesOf } from './memory.ts';
import type { ProxmoxLab } from './options.ts';
import { nodeId } from './places.ts';
import { lackedByGuest, lackedByNode, missingRights, type Rights, rightsOf } from './rights.ts';
import type { GuestEntry, MemberEntry, NodeEntry, StorageEntry } from './shapes.ts';
import { sshProblem, sshWorks } from './ssh.ts';
import { spaceOf, volumesOf } from './storage.ts';

type Machine = Draft<typeof machine>;
type MachineState = Machine['state'];
interface Metric {
  id: string;
  metric: string;
  value: number;
  timestamp: number;
}

const PLATFORM = 'platform';
const locks: Record<string, string> = {
  backup: 'Backup',
  clone: 'Clone',
  create: 'Creation',
  disk: 'Disk change',
  migrate: 'Migration',
  rollback: 'Rollback',
  snapshot: 'Snapshot',
  'snapshot-delete': 'Snapshot removal',
  suspending: 'Suspend',
  suspended: 'Suspended',
};

const unique = (names: string[]) => [...new Set(names)];
const linkTo = (lab: ProxmoxLab, id: string) =>
  `${lab.config.address.replace(/\/+$/, '')}/#v1:0:=${encodeURIComponent(id)}`;

function settle(id: string, found: MachineState, now: number): { state: MachineState; since?: number } {
  const expected = memory.expected.get(id);
  if (expected && (expected.state === found || expected.until < now)) memory.expected.delete(id);
  const state = memory.expected.get(id)?.state ?? found;
  const known = memory.since.get(id);
  if (known?.state === state) return known.at > 0 ? { state, since: known.at } : { state };
  const at = known ? now : 0;
  memory.since.set(id, { state, at });
  return at > 0 ? { state, since: at } : { state };
}

async function networkOfNodes(lab: ProxmoxLab): Promise<Map<string, { download?: number; upload?: number }>> {
  const metrics = (await readIfAllowed<{ data: Metric[] }>(lab, '/cluster/metrics/export'))?.data ?? [];
  const counters = new Map<string, { clock: number; net_in: number; net_out: number }>();
  for (const { id, metric, value, timestamp } of metrics) {
    if (!id.startsWith('node/') || (metric !== 'net_in' && metric !== 'net_out')) continue;
    const counter = counters.get(id) ?? { clock: timestamp, net_in: 0, net_out: 0 };
    counter[metric] = value;
    counters.set(id, counter);
  }
  return new Map([...counters].map(([id, { clock, net_in, net_out }]) => [id, ratesOf(id, clock, net_in, net_out)]));
}

function nodeMachine(
  lab: ProxmoxLab,
  entry: NodeEntry,
  context: { ip?: string; storages: StorageEntry[]; rates?: object; rights: Rights; alone: boolean; ssh: boolean },
): Machine {
  const id = nodeId(entry.node);
  const online = entry.status !== 'offline';
  const lacks = lackedByNode(context.rights, entry.node);
  return {
    id,
    name: entry.node,
    link: linkTo(lab, id),
    type: 'physical',
    platform: PLATFORM,
    threads: entry.maxcpu,
    memorySize: entry.maxmem ?? 0,
    hostnames: [entry.node],
    ...(context.ip ? { ips: [context.ip] } : {}),
    os: 'Proxmox VE',
    ...memory.facts.get(id),
    ...settle(id, online ? 'online' : 'offline', Date.now()),
    ...(online
      ? {
          cpu: (entry.cpu ?? 0) * 100,
          memoryUsed: entry.mem ?? 0,
          ...spaceOf(entry, context.storages),
          ...context.rates,
          bootedAt: bootOf(id, entry.uptime),
        }
      : {}),
    cannot: unique([
      'move',
      'powerOff',
      'suspend',
      'resume',
      'setup',
      ...lacks,
      ...(context.ssh ? [] : ['runner']),
      ...(online ? ['start'] : ['terminal', 'runner', 'logs', 'reboot', 'shutdown']),
      ...(context.alone ? ['start'] : []),
    ]),
  };
}

const guestState = ({ status }: GuestEntry, host: string | undefined): MachineState => {
  if (host === 'offline') return 'offline';
  return status === 'running' ? 'online' : 'stopped';
};

function guestLimits(entry: GuestEntry, context: { rights: Rights; alone: boolean; ssh: boolean }): string[] {
  const id = entry.id;
  const running = entry.status === 'running';
  const paused = entry.status === 'paused';
  const container = entry.type === 'lxc';
  const runs = container ? context.ssh : memory.agents.has(id);
  return unique([
    ...lackedByGuest(context.rights, entry.vmid),
    ...(running && runs ? [] : ['runner']),
    ...(running && (container || memory.shells.has(id)) ? [] : ['terminal']),
    ...(running || paused ? ['start'] : ['powerOff']),
    ...(running ? [] : ['shutdown', 'reboot', 'suspend']),
    ...(paused ? [] : ['resume']),
    ...(container ? ['suspend'] : []),
    ...(context.alone ? ['move'] : []),
  ]);
}

function guestMachine(
  lab: ProxmoxLab,
  entry: GuestEntry,
  context: { host?: string; rights: Rights; alone: boolean; ssh: boolean },
): Machine {
  const { id } = entry;
  const now = Date.now();
  const status = settle(id, guestState(entry, context.host), now);
  const live = entry.status === 'running' && context.host !== 'offline';
  const tags = (entry.tags ?? '').split(/[;, ]+/).filter(Boolean);
  const disk = entry.type === 'lxc' ? { diskUsed: entry.disk, diskSize: entry.maxdisk } : { diskSize: entry.maxdisk };
  return {
    id,
    name: entry.name || String(entry.vmid),
    link: linkTo(lab, id),
    type: entry.type === 'lxc' ? 'container' : 'virtual',
    host: nodeId(entry.node),
    platform: PLATFORM,
    threads: entry.maxcpu,
    memorySize: entry.maxmem ?? 0,
    ...(entry.type === 'lxc' && !live ? { diskSize: entry.maxdisk } : disk),
    ...memory.facts.get(id),
    ...status,
    ...(live
      ? {
          cpu: Math.min(100, (entry.cpu ?? 0) * 100),
          memoryUsed: Math.min(entry.mem ?? 0, entry.maxmem ?? Number.MAX_SAFE_INTEGER),
          ...ratesOf(id, entry.uptime ?? 0, entry.netin ?? 0, entry.netout ?? 0),
          bootedAt: bootOf(id, entry.uptime, now),
        }
      : {}),
    ...(tags.length > 0 ? { tags } : {}),
    ...(entry.lock ? { locked: locks[entry.lock] ?? entry.lock } : {}),
    cannot: guestLimits(entry, context),
  };
}

function platformOf(nodes: NodeEntry[]): Draft<typeof platform> {
  return {
    id: PLATFORM,
    name: memory.cluster ?? 'Proxmox VE',
    logo: 'proxmox',
    state: 'online',
    type: 'virtualization',
    version: memory.version,
    machines: nodes.map(({ node }) => nodeId(node)),
    shared: memory.failover,
  };
}

const started = Date.now();
function issuesOf(members: MemberEntry[], quorate: boolean, rights: Rights): Draft<typeof issue>[] {
  const issues: Draft<typeof issue>[] = [];
  if (!quorate) {
    const away = members.filter(({ online }) => !online).length;
    const since = settleSince('quorum');
    issues.push({
      id: 'quorum',
      name: `No quorum in ${memory.cluster}`,
      level: 'bad',
      why: `${away} of ${members.length} nodes ${away === 1 ? 'is' : 'are'} offline. Guests cannot be started or changed`,
      since,
    });
  } else memory.since.delete('quorum');
  const missing = missingRights(rights);
  if (missing.length > 0)
    issues.push({
      id: 'rights',
      name: 'Rights of the API token',
      level: 'look',
      why: `Missing ${missing.join(', ')}`,
      since: started,
    });
  const ssh = sshProblem();
  if (ssh) issues.push({ id: 'ssh', name: 'SSH access to Proxmox VE', level: 'look', why: ssh, since: started });
  for (const [node, why] of memory.updateSources)
    issues.push({
      id: `sources/${node}`,
      name: `Updates of ${node}`,
      machine: nodeId(node),
      level: 'look',
      why,
      since: started,
    });
  return issues;
}

function settleSince(id: string): number {
  const known = memory.since.get(id)?.at ?? Date.now();
  memory.since.set(id, { state: id, at: known });
  return known;
}

export async function collectState(lab: ProxmoxLab) {
  const [{ quorate }, rates, rights, ssh] = await Promise.all([
    loadBasics(lab),
    networkOfNodes(lab),
    rightsOf(lab),
    sshWorks(lab),
  ]);
  const { resources, members } = memory;
  const nodes = resources.filter((entry) => entry.type === 'node');
  const storages = resources.filter((entry) => entry.type === 'storage');
  const guests = resources.filter((entry): entry is GuestEntry => entry.type === 'qemu' || entry.type === 'lxc');
  const states = new Map(nodes.map(({ node, status: state }) => [node, state as string]));
  const shared = { rights, alone: nodes.length < 2, ssh };
  return {
    platform: platformOf(nodes),
    machine: [
      ...nodes.map((entry) =>
        nodeMachine(lab, entry, {
          ...shared,
          ip: members.find(({ name }) => name === entry.node)?.ip,
          storages,
          rates: rates.get(entry.id),
        }),
      ),
      ...guests
        .filter(({ template }) => !template)
        .map((entry) => guestMachine(lab, entry, { ...shared, host: states.get(entry.node) })),
    ],
    volume: volumesOf(storages, nodes),
    issue: issuesOf(members, quorate, rights),
  };
}
