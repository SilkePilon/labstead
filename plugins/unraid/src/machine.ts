import type { Draft, Item, machine, platform } from '@labstead/sdk';
import { itemsOf } from '../../_ups/items.ts';
import { shareOf } from '../../_ups/reading.ts';
import { ask, bareId, change } from './graph.ts';
import type { NasLab } from './options.ts';
import type { Battery, Card, Domain, Info, Metrics } from './shapes.ts';
import { spaceUsed } from './storage.ts';

type Machine = Draft<typeof machine>;

export const SYSTEM = 'system';
const HOUR = 3_600_000;
const GUEST = 'vm/';
const unnamed =
  /^(not specified|to be filled|system product name|default string|system manufacturer|unknown|none$|\s*$)/i;
const inner = /^(lo|docker|br-|veth|virbr|vnet|shim-|tun|tap|wg|tailscale|sit|bond|br\d|vhost|macvtap)|[.@]/;
const archs: Record<string, Machine['arch']> = { x64: 'amd64', x86_64: 'amd64', arm64: 'arm64' };

const factsWanted = {
  info: {
    machineId: true,
    os: { hostname: true, kernel: true, uptime: true, arch: true },
    cpu: { manufacturer: true, brand: true, threads: true },
    system: { manufacturer: true, model: true, uuid: true, virtual: true },
    baseboard: { manufacturer: true, model: true },
    versions: { core: { unraid: true, api: true } },
    networkInterfaces: {
      name: true,
      macAddress: true,
      virtual: true,
      internal: true,
      ipAddress: true,
      ipv4Addresses: { address: true },
      ipv6Addresses: { address: true },
    },
    devices: { network: { iface: true, mac: true, virtual: true } },
  },
} as const;
const liveWanted = {
  metrics: {
    cpu: { percentTotal: true, cpus: { percentTotal: true } },
    memory: { total: true, available: true, swapTotal: true, swapUsed: true },
    network: { name: true, rxSec: true, txSec: true },
  },
  info: { cpu: { packages: { temp: true } } },
} as const;

let facts: { at: number; info: Info['info'] } | undefined;
export async function readFacts(lab: NasLab): Promise<Info['info']> {
  if (facts && Date.now() - facts.at < HOUR) return facts.info;
  const { info } = await ask<Info>(lab, 'facts', factsWanted);
  facts = { at: Date.now(), info: info ?? {} };
  return facts.info;
}

const named = (...words: (string | null | undefined)[]) =>
  words
    .map((word) => word?.trim() ?? '')
    .filter((word) => !unnamed.test(word))
    .join(' ') || undefined;

const isReal = ({ name, virtual, internal }: Card) => !virtual && !internal && !inner.test(name);

export function liveOf({ metrics, info }: Partial<Metrics>): Partial<Machine> {
  const { cpu, memory, network } = metrics ?? {};
  const cards = (network ?? []).filter(({ name }) => !inner.test(name));
  const heat = (info?.cpu?.packages?.temp ?? []).filter((value) => value > 0 && value < 130);
  return {
    ...(cpu ? { cpu: shareOf(cpu.percentTotal), perThread: cpu.cpus?.map((one) => ({ cpu: one.percentTotal })) } : {}),
    ...(memory
      ? { memorySize: Number(memory.total), memoryUsed: Math.max(0, Number(memory.total) - Number(memory.available)) }
      : {}),
    ...(Number(memory?.swapTotal) > 0
      ? { swapSize: Number(memory?.swapTotal), swapUsed: Number(memory?.swapUsed ?? 0) }
      : {}),
    ...(cards.length > 0
      ? {
          download: cards.reduce((sum, { rxSec }) => sum + rxSec, 0),
          upload: cards.reduce((sum, { txSec }) => sum + txSec, 0),
        }
      : {}),
    temperature: heat.length > 0 ? Math.max(...heat) : undefined,
  };
}

const cardsOf = ({ networkInterfaces, devices }: Info['info']): Card[] =>
  networkInterfaces ??
  (devices?.network ?? []).map(({ iface, mac, virtual }) => ({ name: iface, macAddress: mac, virtual }));

function machineOf(info: Info['info'], live: Partial<Machine>): Machine {
  const { os, cpu, system, baseboard, versions } = info;
  const networkInterfaces = cardsOf(info);
  const cards = networkInterfaces.filter(isReal);
  const booted = Date.parse(os?.uptime ?? '');
  const isVirtual = system?.virtual === true;
  return {
    id: SYSTEM,
    name: os?.hostname || 'Unraid',
    state: 'online',
    type: isVirtual ? 'virtual' : 'physical',
    shape: 'nas',
    platform: SYSTEM,
    os: 'Unraid',
    osVersion: versions?.core?.unraid ?? undefined,
    kernel: os?.kernel ?? undefined,
    arch: archs[os?.arch ?? ''],
    model: named(system?.manufacturer, system?.model) ?? named(baseboard?.manufacturer, baseboard?.model),
    chip: named(cpu?.manufacturer, cpu?.brand),
    threads: cpu?.threads ?? undefined,
    bootedAt: Number.isNaN(booted) ? undefined : booted,
    ...live,
    ...spaceUsed(),
    hostnames: os?.hostname ? [os.hostname] : undefined,
    uuid: system?.uuid && !/^0+[-0]*$/.test(system.uuid) ? system.uuid.toLowerCase() : undefined,
    macs: [...new Set(cards.flatMap(({ macAddress: mac }) => (mac ? [mac.toLowerCase()] : [])))],
    ips: networkInterfaces
      .filter(({ name, internal }) => !internal && !/^(lo|docker|br-|veth|virbr|vnet|shim-)/.test(name))
      .flatMap(({ ipAddress, ipv4Addresses = [], ipv6Addresses = [] }) => [
        ...new Set([ipAddress ?? '', ...[...ipv4Addresses, ...ipv6Addresses].map(({ address }) => address)]),
      ])
      .map((address) => address.split('/')[0]!)
      .filter((address) => address && !/^(fe80:|169\.254\.|127\.)/i.test(address)),
    cannot: ['start', 'reboot', 'shutdown', 'powerOff'],
  };
}

const platformOf = ({ name, osVersion }: Machine): Draft<typeof platform> => ({
  id: SYSTEM,
  name,
  state: 'online',
  type: 'storage',
  version: osVersion,
  machines: [SYSTEM],
});

const guestStates: Record<string, Machine['state']> = {
  RUNNING: 'online',
  IDLE: 'online',
  NOSTATE: 'starting',
  SHUTDOWN: 'online',
  PAUSED: 'stopped',
  PMSUSPENDED: 'stopped',
  SHUTOFF: 'stopped',
  CRASHED: 'offline',
};
const guestActions = ['shutdown', 'reboot', 'powerOff'];

export function guestOf({ id, name, state: word }: Domain): Machine {
  const uuid = bareId(id).toLowerCase();
  const state = guestStates[word] ?? 'offline';
  return {
    id: GUEST + uuid,
    name: name || uuid,
    state,
    type: 'virtual',
    host: SYSTEM,
    uuid: /^[\da-f-]{36}$/.test(uuid) ? uuid : undefined,
    cannot: state === 'online' ? ['start'] : guestActions,
  };
}

async function readGuests(lab: NasLab): Promise<Machine[]> {
  const { vms } = await ask<{ vms: { domains?: Domain[] | null } | null }>(lab, 'guests', {
    vms: { domains: { id: true, name: true, state: true } },
  }).catch((error: unknown) => {
    lab.log('Virtual machines', error);
    return { vms: null };
  });
  return (vms?.domains ?? []).map(guestOf);
}

const nominal = {
  upsDevices: {
    id: true,
    name: true,
    model: true,
    status: true,
    battery: { chargeLevel: true, estimatedRuntime: true },
    power: { inputVoltage: true, loadPercentage: true, currentPower: true },
  },
} as const;

async function readBatteries(lab: NasLab) {
  const { upsDevices } = await ask<{ upsDevices: Battery[] | null }>(lab, 'ups', nominal).catch((error: unknown) => {
    lab.log('UPS', error);
    return { upsDevices: null };
  });
  return itemsOf(
    lab,
    (upsDevices ?? []).map(({ id, name, model, status, battery, power }) => {
      const words = status.toUpperCase();
      return {
        id,
        name,
        model,
        online: !/OFFLINE|COMMLOST|SHUTTING DOWN/.test(words),
        onBattery: /ON ?BATT/.test(words),
        charge: shareOf(battery.chargeLevel),
        runtime: battery.estimatedRuntime * 1000,
        load: shareOf(power.loadPercentage),
        power: power.currentPower ?? undefined,
        input: power.inputVoltage,
        low: /LOW ?BATT/.test(words),
        worn: /REPLACE ?BATT/.test(words),
        overloaded: /OVERLOAD/.test(words),
        testFailed: false,
      };
    }),
    { controls: false },
  );
}

export async function collectSystem(lab: NasLab) {
  const [info, live, guests, { ups }] = await Promise.all([
    readFacts(lab),
    ask<Metrics>(lab, 'live', liveWanted),
    readGuests(lab),
    readBatteries(lab),
  ]);
  const machine = machineOf(info, liveOf(live));
  return {
    platform: platformOf(machine),
    machine: [machine, ...guests],
    ups: ups.map((one) => ({ ...one, machines: [SYSTEM] })),
  };
}

export async function readName(lab: NasLab) {
  facts = undefined;
  const { os, versions, machineId, system } = await readFacts(lab);
  const same = machineId || system?.uuid;
  return {
    name: os?.hostname ?? undefined,
    version: versions?.core?.unraid ?? undefined,
    about: 'Unraid',
    ...(same ? { same: `${bareId(same)} ${os?.hostname ?? ''}`.trim() } : {}),
  };
}

type Power = 'start' | 'stop' | 'reboot' | 'forceStop';
export async function changeGuest(lab: NasLab, item: Pick<Item, 'id'>, how: Power) {
  if (!item.id.startsWith(GUEST)) throw new Error('The API of Unraid cannot do this');
  await change(lab, `mutation ($id: PrefixedID!) { vm { ${how}(id: $id) } }`, { id: item.id.slice(GUEST.length) });
  lab.refresh('system');
}
