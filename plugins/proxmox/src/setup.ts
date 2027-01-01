import { type Change, HostError, type Item, type Setup, type SetupAnswer } from '@labstead/sdk';
import { read, write } from './api.ts';
import { ready } from './basics.ts';
import { disksOf, type GuestDisk } from './guest-config.ts';
import { nodeOf } from './memory.ts';
import type { ProxmoxLab } from './options.ts';
import { type Guest, isGuest, ownId, readPlace } from './places.ts';
import { guestPath } from './power.ts';
import type { Config } from './shapes.ts';
import { follow, isTask } from './tasks.ts';

const MIB = 2 ** 20;
const GIB = 2 ** 30;
const DEFAULT_MEMORY = 512;
const folders = { qemu: 'qemu-server', lxc: 'lxc' } as const;

const notFor = {
  image: 'A machine has no image',
  chart: 'A machine has no chart',
  wait: 'Proxmox VE waits 3 minutes',
  replicas: 'A machine runs once',
  reach: 'Set this on the apps inside',
  machines: 'Move the machine with its own button',
  variables: 'A machine has no variables',
} as const;

const guestOf = (lab: ProxmoxLab, item: Item): Guest => {
  const place = readPlace(ownId(item, lab.connection.id));
  if (!isGuest(place)) throw new HostError('input', 'Only virtual and container machines have these settings');
  return place;
};
const fileOf = (guest: Guest) => `/etc/pve/nodes/${nodeOf(guest.vmid)}/${folders[guest.type]}/${guest.vmid}.conf`;
const configOf = (lab: ProxmoxLab, guest: Guest) => read<Config>(lab, `${guestPath(guest)}/config`);

export function memoryOf(config: Config): number {
  const text = String(config.memory ?? DEFAULT_MEMORY);
  return Number(/^(?:current=)?(\d+)/.exec(text)?.[1] ?? DEFAULT_MEMORY) * MIB;
}

export function setupOf(config: Config, type: Guest['type']): Setup {
  const balloon = Number(config.balloon ?? 0);
  return {
    memory: memoryOf(config),
    ...(type === 'qemu' ? { reserved: balloon > 0 ? balloon * MIB : null } : {}),
    cpu: config.cores ? Number(config.cores) * Number(config.sockets ?? 1) : type === 'qemu' ? 1 : null,
    restart: Number(config.onboot ?? 0) === 1 ? 'always' : 'never',
    storage: disksOf(config, type).map(({ id, path, size }) => ({ id, name: id, path, size, grows: true })),
  };
}

export async function readSetup(lab: ProxmoxLab, { item }: { item: Item }): Promise<SetupAnswer> {
  await ready(lab);
  const guest = guestOf(lab, item);
  const config = await configOf(lab, guest);
  const hotplug = String(config.hotplug ?? 'network,disk,usb');
  const live = (what: string) => guest.type === 'lxc' || hotplug.includes(what) || hotplug === '1';
  return {
    setup: setupOf(config, guest.type),
    locks: {
      ...notFor,
      ...(guest.type === 'lxc' ? { reserved: 'A container takes only what it uses' } : {}),
      ...(Number(config.sockets ?? 1) > 1 ? { cpu: 'This machine has several sockets. Change it in Proxmox VE' } : {}),
      ...(config.lock ? { memory: 'Locked by a task', cpu: 'Locked by a task', storage: 'Locked by a task' } : {}),
    },
    restarts: [...(live('memory') ? [] : (['memory'] as const)), ...(live('cpu') ? [] : (['cpu'] as const))],
    file: { path: fileOf(guest) },
  };
}

interface Plan {
  config: Record<string, string | number | undefined>;
  grow: { disk: GuestDisk; size: number }[];
}

function planFor(config: Config, type: Guest['type'], change: Partial<Setup>): Plan {
  const now = setupOf(config, type);
  const plan: Plan = { config: {}, grow: [] };
  if (change.memory && change.memory !== now.memory) plan.config.memory = Math.round(change.memory / MIB);
  if (change.reserved !== undefined && change.reserved !== now.reserved && type === 'qemu')
    plan.config.balloon = change.reserved === null ? undefined : Math.round(change.reserved / MIB);
  if (change.cpu !== undefined && change.cpu !== now.cpu)
    plan.config.cores = change.cpu === null ? undefined : Math.max(1, Math.round(change.cpu));
  if (change.restart !== undefined && change.restart !== now.restart)
    plan.config.onboot = change.restart === 'never' ? 0 : 1;
  const size = change.memory ?? now.memory ?? 0;
  const reserved = change.reserved === undefined ? now.reserved : change.reserved;
  if (reserved && reserved > size) throw new HostError('input', 'The reserved memory is larger than the memory');
  const disks = disksOf(config, type);
  for (const wanted of change.storage ?? []) {
    const disk = disks.find(({ id }) => id === wanted.id);
    if (!disk || wanted.size === undefined || wanted.size === disk.size) continue;
    if (disk.size !== undefined && wanted.size < disk.size)
      throw new HostError('input', `${disk.id} cannot be made smaller`);
    plan.grow.push({ disk, size: Math.ceil(wanted.size / GIB) });
  }
  return plan;
}

const fileText = (config: Config) =>
  Object.entries(config)
    .filter(([key, value]) => value !== undefined && key !== 'digest' && key !== 'description')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}: ${value}\n`)
    .join('');

export function changedConfig(config: Config, plan: Plan): Config {
  const after: Config = { ...config, ...plan.config };
  for (const { disk, size } of plan.grow)
    after[disk.id] = String(config[disk.id]).replace(/size=[\d.]+[KMGT]?/, `size=${size}G`);
  return after;
}

export async function planSetup(
  lab: ProxmoxLab,
  { item, change }: { item: Item; change: Partial<Setup> },
): Promise<{ files: Change[] }> {
  await ready(lab);
  const guest = guestOf(lab, item);
  const config = await configOf(lab, guest);
  const after = fileText(changedConfig(config, planFor(config, guest.type, change)));
  const before = fileText(config);
  return { files: after === before ? [] : [{ path: fileOf(guest), before, after }] };
}

export async function applySetup(
  lab: ProxmoxLab,
  { item, change, files }: { item: Item; change: Partial<Setup>; files: Change[] },
): Promise<void> {
  await ready(lab);
  const guest = guestOf(lab, item);
  const config = await configOf(lab, guest);
  if (files[0] && fileText(config) !== files[0].before)
    throw new HostError('input', 'The settings changed in the meantime. Review them again');
  const { config: changed, grow } = planFor(config, guest.type, change);
  const path = guestPath(guest);
  const removed = Object.keys(changed).filter((key) => changed[key] === undefined);
  if (Object.keys(changed).length > 0) {
    await write(lab, 'PUT', `${path}/config`, {
      ...changed,
      delete: removed.length > 0 ? removed.join(',') : undefined,
      digest: config.digest as string | undefined,
    });
    lab.step('Settings saved');
  }
  for (const { disk, size } of grow) {
    lab.step(`Growing ${disk.id} to ${size} GB…`);
    const answer = await write(lab, 'PUT', `${path}/resize`, { disk: disk.id, size: `${size}G` });
    if (isTask(answer)) await follow(lab, answer);
    if (guest.type === 'qemu') lab.note('The file system inside the machine may have to grow too');
  }
  lab.refresh('details');
  lab.refresh('state');
}
