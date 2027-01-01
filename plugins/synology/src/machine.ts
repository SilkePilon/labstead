import type { Draft, machine, platform } from '@labstead/sdk';
import { itemsOf } from '../../_ups/items.ts';
import { shareOf } from '../../_ups/reading.ts';
import { learnClock } from './clock.ts';
import { DsmError, dsm, maybe } from './dsm.ts';
import type { NasLab } from './options.ts';
import type { Battery, Hardware, Info, Network, Utilization } from './shapes.ts';
import { spaceUsed } from './storage.ts';
import { versionOf } from './version.ts';

type Machine = Draft<typeof machine>;

export const SYSTEM = 'system';
const KIB = 1024;
const MIB = 1024 ** 2;
const HOUR = 3_600_000;
const inner = /^(lo|docker|veth|br-|sit|tun|tap)/;

let facts: { at: number; hardware?: Hardware; network?: Network } | undefined;
async function readFacts(lab: NasLab) {
  if (facts && Date.now() - facts.at < HOUR) return facts;
  const [hardware, network] = await Promise.all([
    maybe(dsm<Hardware>(lab, 'SYNO.Core.System', 'info')),
    maybe(dsm<Network>(lab, 'SYNO.DSM.Network', 'list', { version: 2 })),
  ]);
  facts = { at: Date.now(), hardware, network };
  return facts;
}

const macOf = (mac: string | undefined) => {
  const text = mac?.toLowerCase().replaceAll('-', ':');
  return text && /^([\da-f]{2}:){5}[\da-f]{2}$/.test(text) ? [text] : [];
};

export function loadOf({ cpu, memory, network }: Utilization): Partial<Machine> {
  const { total_real: size, avail_real: free, buffer = 0, cached = 0 } = memory ?? {};
  const { total_swap: swap, avail_swap: swapFree } = memory ?? {};
  const all = network?.find(({ device }) => device === 'total');
  const minute = cpu?.['1min_load'];
  return {
    ...(cpu ? { cpu: shareOf((cpu.user_load ?? 0) + (cpu.system_load ?? 0) + (cpu.other_load ?? 0)) } : {}),
    ...(minute === undefined ? {} : { load: minute / 100 }),
    ...(size && free !== undefined
      ? { memorySize: size * KIB, memoryUsed: Math.max(0, size - free - buffer - cached) * KIB }
      : {}),
    ...(swap && swapFree !== undefined ? { swapSize: swap * KIB, swapUsed: (swap - swapFree) * KIB } : {}),
    ...(all ? { download: all.rx, upload: all.tx } : {}),
  };
}

export const nameOf = (info: Info, network: Network | undefined) => network?.hostname || info.model;

async function readMachine(lab: NasLab): Promise<Machine> {
  const [info, load, { hardware, network }] = await Promise.all([
    dsm<Info>(lab, 'SYNO.DSM.Info', 'getinfo', { version: 2 }),
    maybe(dsm<Utilization>(lab, 'SYNO.Core.System.Utilization', 'get')),
    readFacts(lab),
  ]);
  learnClock(info.time);
  const cards = (network?.interfaces ?? []).filter(({ id }) => !inner.test(id));
  const chip = [hardware?.cpu_vendor, hardware?.cpu_family, hardware?.cpu_series].filter(Boolean).join(' ');
  const name = nameOf(info, network);
  return {
    id: SYSTEM,
    name,
    state: 'online',
    type: /^virtualdsm/i.test(info.model) ? 'virtual' : 'physical',
    shape: 'nas',
    platform: SYSTEM,
    os: 'DSM',
    osVersion: versionOf(info.version_string),
    model: `Synology ${info.model}`,
    chip: chip || undefined,
    temperature: info.temperature || undefined,
    bootedAt: Math.round((Date.now() - info.uptime * 1000) / 60_000) * 60_000,
    memorySize: info.ram * MIB,
    ...(load ? loadOf(load) : {}),
    ...spaceUsed(),
    hostnames: network?.hostname ? [network.hostname] : undefined,
    macs: [...new Set(cards.flatMap(({ mac }) => macOf(mac)))],
    ips: cards.flatMap(({ ip = [], ipv6 = [] }) => [
      ...ip.map(({ address }) => address).filter((address) => !/^(169\.254\.|0\.)/.test(address)),
      ...ipv6.filter(({ scope }) => scope === 'global').map(({ address }) => address),
    ]),
    cannot: ['start', 'powerOff'],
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

const AWAY = ['usb_ups_status_unknown', ''];
const BATTERY = ['usb_ups_status_battery', 'usb_ups_status_low_batt'];

async function readBattery(lab: NasLab) {
  const found = await maybe(dsm<Battery>(lab, 'SYNO.Core.ExternalDevice.UPS', 'get'));
  const isThere = found?.enable && !AWAY.includes(found.status ?? '');
  const model = [found?.manufacture, found?.model].filter(Boolean).join(' ');
  return itemsOf(
    lab,
    isThere
      ? [
          {
            id: 'ups',
            name: model || 'UPS',
            model: model || undefined,
            online: found.status !== 'usb_ups_status_off',
            onBattery: BATTERY.includes(found.status),
            charge: shareOf(found.charge),
            runtime: found.runtime ? found.runtime * 1000 : undefined,
            low: found.status === 'usb_ups_status_low_batt',
            worn: false,
            overloaded: false,
            testFailed: false,
          },
        ]
      : [],
    { controls: false },
  );
}

export async function collectSystem(lab: NasLab) {
  const [machine, { ups, issue }] = await Promise.all([readMachine(lab), readBattery(lab)]);
  return {
    platform: platformOf(machine),
    machine,
    ups: ups.map((one) => ({ ...one, machines: [SYSTEM] })),
    issue,
  };
}

export async function readName(lab: NasLab) {
  const [info, network] = await Promise.all([
    dsm<Info>(lab, 'SYNO.DSM.Info', 'getinfo', { version: 2 }),
    maybe(dsm<Network>(lab, 'SYNO.DSM.Network', 'list', { version: 2 })),
    dsm(lab, 'SYNO.Core.System.Status', 'get').catch((error: unknown) => {
      if (error instanceof DsmError && error.code === 'denied')
        throw new DsmError('denied', 'Add this account to the group administrators', error.number);
      if (!(error instanceof DsmError)) throw error;
    }),
  ]);
  return {
    name: nameOf(info, network),
    version: versionOf(info.version_string),
    about: `Synology ${info.model}`,
    same: info.serial,
  };
}

export async function power(lab: NasLab, method: 'reboot' | 'shutdown') {
  await dsm(lab, 'SYNO.Core.System', method);
}
