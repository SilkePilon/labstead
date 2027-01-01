import type { Draft, machine, platform } from '@labstead/sdk';
import type { NasLab } from './options.ts';
import type { Session } from './session.ts';
import { use } from './session.ts';
import type { Dataset, Interface, Realtime, SystemInfo } from './shapes.ts';
import { rootQuery } from './storage.ts';

type Machine = Draft<typeof machine>;

export const SYSTEM = 'system';

const unnamed = /^(not specified|to be filled|system product name|default string|standard pc|unknown|none$)/i;
const virtual = /qemu|kvm|vmware|virtualbox|xen|bochs|virtual machine|proxmox/i;

let basics: Machine | undefined;
let live: Partial<Machine> = {};

const noVirtualTwin = ['start', 'powerOff'];
const current = (): Machine | undefined => (basics ? { ...basics, ...live } : undefined);

export function factsOf(system: SystemInfo, cards: Interface[], reasons: string[], roots: Dataset[]): Machine {
  const real = cards.filter(({ type }) => type === 'PHYSICAL');
  const product = system.system_product ?? '';
  const diskUsed = roots.reduce((sum, { used }) => sum + Number(used.parsed), 0);
  return {
    id: SYSTEM,
    name: system.hostname,
    state: 'online',
    type: virtual.test(`${system.system_manufacturer} ${product}`) ? 'virtual' : 'physical',
    shape: 'nas',
    platform: SYSTEM,
    hostnames: [system.hostname],
    macs: [
      ...new Set(
        real
          .map(({ state }) => state.permanent_link_address ?? state.hardware_link_address ?? state.link_address)
          .filter((mac) => mac !== undefined)
          .map((mac) => mac.toLowerCase()),
      ),
    ],
    ips: cards
      .flatMap(({ state }) => state.aliases)
      .filter(({ type, address }) => type.startsWith('INET') && !/^(fe80:|127\.|169\.254\.)/i.test(address))
      .map(({ address }) => address),
    os: 'TrueNAS',
    osVersion: system.version.replace(/^TrueNAS-(SCALE-)?/, ''),
    model: unnamed.test(product) || product === '' ? undefined : product,
    chip: system.model,
    threads: system.cores,
    load: system.loadavg[0],
    memorySize: system.physmem,
    bootedAt: system.boottime.$date,
    ...(roots.length > 0
      ? { diskUsed, diskSize: diskUsed + roots.reduce((sum, { available }) => sum + Number(available.parsed), 0) }
      : {}),
    rebootNeeded: reasons.length > 0,
    rebootReason: reasons[0],
    cannot: noVirtualTwin,
  };
}

export function liveOf({ cpu, memory, interfaces }: Realtime): Partial<Machine> {
  const { cpu: whole, ...threads } = cpu;
  const heat = Object.values(cpu).flatMap(({ temp }) => (temp ? [temp] : []));
  const cards = Object.entries(interfaces).filter(([name]) => !/^(lo|br|veth|docker|vnet|tap)/.test(name));
  const sum = (way: 'received_bytes_rate' | 'sent_bytes_rate') =>
    cards.reduce((all, [, card]) => all + (card[way] ?? 0), 0);
  return {
    cpu: whole?.usage,
    perThread: Object.values(threads).map(({ usage }) => ({ cpu: usage })),
    temperature: heat.length > 0 ? Math.max(...heat) : undefined,
    memorySize: memory.physical_memory_total,
    memoryUsed: Math.max(0, memory.physical_memory_total - memory.physical_memory_available - memory.arc_size),
    download: sum('received_bytes_rate'),
    upload: sum('sent_bytes_rate'),
  };
}

export function takeLive(lab: NasLab, realtime: Realtime): void {
  live = liveOf(realtime);
  const machine = current();
  if (machine) publish(lab, [machine]);
}

let guests: Machine[] = [];
const publish = (lab: NasLab, [machine]: [Machine]) => lab.publish({ machine: [machine, ...guests] });
export const keepGuests = (found: Machine[]) => {
  guests = found;
};

const isMissing = () => ({ reboot_required_reasons: [] as { reason: string }[] });

export async function readSystem(session: Session): Promise<Machine> {
  const [system, cards, reboot, roots] = await Promise.all([
    session.call<SystemInfo>('system.info'),
    session.call<Interface[]>('interface.query'),
    session.call<{ reboot_required_reasons: { reason: string }[] }>('system.reboot.info').catch(isMissing),
    session.call<Dataset[]>('pool.dataset.query', ...rootQuery),
  ]);
  basics = factsOf(
    system,
    cards,
    reboot.reboot_required_reasons.map(({ reason }) => reason),
    roots,
  );
  return current()!;
}

export const platformOf = ({ name, osVersion }: Machine): Draft<typeof platform> => ({
  id: SYSTEM,
  name,
  state: 'online',
  type: 'storage',
  version: osVersion,
  machines: [SYSTEM],
});

export const readName = (lab: NasLab) =>
  use(lab, async (session) => {
    const [{ hostname, version }, id] = await Promise.all([
      session.call<SystemInfo>('system.info'),
      session.call<string>('system.global.id').catch(() => undefined),
    ]);
    return { name: hostname, version: version.replace(/^TrueNAS-(SCALE-)?/, ''), same: id };
  });
