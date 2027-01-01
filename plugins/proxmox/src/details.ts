import { archOf, askAgent, isPublicAddress } from './agent.ts';
import { readIfAllowed } from './api.ts';
import { ready } from './basics.ts';
import { inGroups } from './groups.ts';
import { coresOf, hasAgent, hasSerial, isWindows, macsOf, notesOf, systemOf, uuidOf } from './guest-config.ts';
import { learnFacts, type Machine, type MachineFacts, memory, onlineNodes } from './memory.ts';
import type { ProxmoxLab } from './options.ts';
import { nodeId } from './places.ts';
import type { Config, GuestEntry, StorageConfig } from './shapes.ts';
import { sshRun, sshWorks } from './ssh.ts';

interface NodeStatus {
  pveversion: string;
  cpuinfo: { model: string };
  'current-kernel'?: { release: string; machine: string };
}
interface Card {
  name: string;
  hwaddr?: string;
  inet?: string;
  inet6?: string;
  'ip-addresses'?: { 'ip-address': string }[];
}
interface Service {
  type: string;
  sid?: string;
}

const identity = [
  'echo "machineId $(cat /etc/machine-id)"',
  'echo "uuid $(cat /sys/class/dmi/id/product_uuid 2>/dev/null)"',
  'echo "model $(cat /sys/class/dmi/id/product_name 2>/dev/null)"',
  'for card in /sys/class/net/*; do [ -e "$card/device" ] && echo "mac $(cat "$card/address")"; done; true',
].join('; ');
const notAModel = /^(to be filled|system product name|default string|none|standard pc)/i;

async function identityOf(lab: ProxmoxLab, node: string): Promise<MachineFacts> {
  const { out } = await sshRun(lab, node, identity, { timeout: '20s' });
  const lines = out.split('\n').map((line) => [line.split(' ', 1)[0]!, line.slice(line.indexOf(' ') + 1).trim()]);
  const one = (name: string) => lines.find(([key, value]) => key === name && value)?.[1];
  const model = one('model');
  return {
    machineId: one('machineId'),
    uuid: one('uuid'),
    ...(model && !notAModel.test(model) ? { model } : {}),
    macs: lines.filter(([key]) => key === 'mac').map(([, value]) => value!),
  };
}

async function nodeFacts(lab: ProxmoxLab, node: string, ssh: boolean): Promise<MachineFacts> {
  const [status, own] = await Promise.all([
    readIfAllowed<NodeStatus>(lab, `/nodes/${node}/status`),
    ssh ? identityOf(lab, node).catch((): MachineFacts => ({})) : ({} as MachineFacts),
  ]);
  if (!status) return own;
  const kernel = status['current-kernel'];
  return {
    ...own,
    chip: status.cpuinfo.model,
    osVersion: status.pveversion.split('/')[1],
    ...(kernel ? { kernel: kernel.release, arch: archOf(kernel.machine) } : {}),
  };
}

const MOST_TIME = 15_000;
const readAt = new Map<string, number>();

const plainAddress = (text: string) => text.split('/')[0]!;
function containerAddresses(cards: Card[], macs: string[]): string[] {
  const real = new Set(macs.map((mac) => mac.toLowerCase()));
  return cards
    .filter(({ hwaddr }) => real.has(hwaddr?.toLowerCase() ?? ''))
    .flatMap(({ inet, inet6, 'ip-addresses': list }) =>
      list ? list.map((entry) => entry['ip-address']) : [inet, inet6].filter((text) => text !== undefined),
    )
    .map(plainAddress)
    .filter(isPublicAddress);
}

const limitOf = (entry: GuestEntry, config: Config) => coresOf(config) ?? entry.maxcpu;

async function containerFacts(lab: ProxmoxLab, entry: GuestEntry, config: Config): Promise<MachineFacts> {
  const macs = macsOf(config);
  const cards =
    entry.status === 'running'
      ? await readIfAllowed<Card[]>(lab, `/nodes/${entry.node}/lxc/${entry.vmid}/interfaces`)
      : undefined;
  const ips = containerAddresses(cards ?? [], macs);
  const arch = { amd64: 'amd64', arm64: 'arm64', armhf: 'arm' }[String(config.arch)] as MachineFacts['arch'];
  return {
    macs,
    hostnames: [String(config.hostname ?? entry.name ?? entry.vmid)],
    ...(ips.length > 0 ? { ips } : {}),
    os: systemOf(config),
    ...(arch ? { arch } : {}),
  };
}

async function virtualFacts(lab: ProxmoxLab, entry: GuestEntry, config: Config): Promise<MachineFacts> {
  const macs = macsOf(config);
  if (hasSerial(config)) memory.shells.add(entry.id);
  else memory.shells.delete(entry.id);
  const path = `/nodes/${entry.node}/qemu/${entry.vmid}`;
  const told = entry.status === 'running' && hasAgent(config) ? await askAgent(lab, path, macs) : undefined;
  if (told && !isWindows(config)) memory.agents.add(entry.id);
  else memory.agents.delete(entry.id);
  const uuid = uuidOf(config);
  return {
    macs,
    ...(uuid ? { uuid } : {}),
    os: systemOf(config),
    ...(entry.name ? { hostnames: [entry.name] } : {}),
    ...told,
  };
}

async function guestFacts(lab: ProxmoxLab, entry: GuestEntry): Promise<MachineFacts> {
  const config = await readIfAllowed<Config>(lab, `/nodes/${entry.node}/${entry.type}/${entry.vmid}/config`);
  if (!config) return {};
  const facts = entry.type === 'lxc' ? containerFacts(lab, entry, config) : virtualFacts(lab, entry, config);
  return {
    threads: limitOf(entry, config),
    autostart: Number(config.onboot ?? 0) === 1,
    notes: notesOf(config),
    ...(await facts),
  };
}

async function readShared(lab: ProxmoxLab): Promise<void> {
  const [storages, services] = await Promise.all([
    readIfAllowed<StorageConfig[]>(lab, '/storage'),
    readIfAllowed<Service[]>(lab, '/cluster/ha/status/current'),
  ]);
  memory.storages = new Map((storages ?? []).map((storage) => [storage.storage, storage]));
  memory.failover = (services ?? []).some(({ type }) => type === 'service');
}

export async function collectDetails(lab: ProxmoxLab) {
  await ready(lab);
  const ssh = await sshWorks(lab);
  const [nodes] = await Promise.all([
    inGroups(onlineNodes(), 4, async (node) => ({
      id: nodeId(node),
      name: node,
      ...learnFacts(nodeId(node), await nodeFacts(lab, node, ssh)),
    })),
    readShared(lab),
  ]);
  const online = new Set(onlineNodes());
  const guests = memory.resources.filter(
    (entry): entry is GuestEntry =>
      (entry.type === 'qemu' || entry.type === 'lxc') && !entry.template && online.has(entry.node),
  );
  const deadline = Date.now() + MOST_TIME;
  const oldest = guests.sort((a, b) => (readAt.get(a.id) ?? 0) - (readAt.get(b.id) ?? 0));
  const machine = await inGroups(oldest, 6, async (entry) => {
    const late = Date.now() > deadline;
    if (!late) readAt.set(entry.id, Date.now());
    const facts = learnFacts(entry.id, late ? {} : await guestFacts(lab, entry));
    return { id: entry.id, name: entry.name ?? String(entry.vmid), ...facts };
  });
  return { machine: [...nodes, ...machine] as Machine[] };
}
