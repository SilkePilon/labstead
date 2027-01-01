import type { Draft, issue, machine, platform } from '@labstead/sdk';
import type { NasLab } from './options.ts';
import { list, maybe, rpc } from './rpc.ts';
import type { Card, Information, Service } from './shapes.ts';
import { spaceUsed } from './storage.ts';

type Machine = Draft<typeof machine>;

export const SYSTEM = 'system';
const MINUTE = 60_000;
const inner = /^(lo|docker|br-|veth|virbr|tap|tun|sit|wg|bond|vlan)|[.@]/;

const numberOf = (value: unknown) => {
  const number = Number(value);
  return value === undefined || value === null || value === '' || Number.isNaN(number) ? undefined : number;
};

export const versionOf = (text: string | undefined) => text?.replace(/ \(.*\)$/, '').replace(/-\d+$/, '');

interface Count {
  at: number;
  received: number;
  sent: number;
}
let before: Count | undefined;

export function speedOf(last: Count | undefined, now: Count): Pick<Machine, 'download' | 'upload'> {
  const seconds = last ? (now.at - last.at) / 1000 : 0;
  if (!last || seconds <= 0 || now.received < last.received || now.sent < last.sent) return {};
  return { download: (now.received - last.received) / seconds, upload: (now.sent - last.sent) / seconds };
}

function readSpeed(cards: Card[]) {
  const sum = (field: 'rx_bytes' | 'tx_bytes') =>
    cards.reduce((all, { stats }) => all + (stats && !Array.isArray(stats) ? Number(stats[field] ?? 0) : 0), 0);
  const now = { at: Date.now(), received: sum('rx_bytes'), sent: sum('tx_bytes') };
  const speed = speedOf(before, now);
  before = now;
  return speed;
}

let ticks: { busy: number; total: number } | undefined;
function readCpu({ cpuBusyTicks: busy, cpuTotalTicks: total, cpuUtilization }: Information): number | undefined {
  const last = ticks;
  ticks = busy === undefined || total === undefined ? undefined : { busy, total };
  if (!last || !ticks || ticks.total <= last.total || ticks.busy < last.busy) return numberOf(cpuUtilization);
  return Math.min(100, ((ticks.busy - last.busy) / (ticks.total - last.total)) * 100);
}

function machineOf(info: Information, all: Card[]): Machine {
  const cards = all.filter(({ devicename }) => !inner.test(devicename));
  const [total, available] = [numberOf(info.memTotal), numberOf(info.memAvailable)];
  const [name = info.hostname] = info.hostname.split('.');
  return {
    id: SYSTEM,
    name,
    state: 'online',
    type: 'physical',
    shape: 'nas',
    platform: SYSTEM,
    os: 'openmediavault',
    osVersion: versionOf(info.version),
    kernel: info.kernel?.replace(/^Linux /, ''),
    chip: info.cpuModelName,
    threads: numberOf(info.cpuCores) || undefined,
    cpu: readCpu(info),
    load: numberOf(info.loadAverage?.['1min']),
    memorySize: total,
    memoryUsed: total !== undefined && available !== undefined ? total - available : numberOf(info.memUsed),
    bootedAt: info.uptime ? Math.round((Date.now() - info.uptime * 1000) / MINUTE) * MINUTE : undefined,
    rebootNeeded: info.rebootRequired,
    ...readSpeed(cards),
    ...spaceUsed(),
    hostnames: [...new Set([name, info.hostname])],
    macs: [...new Set(cards.flatMap(({ ether }) => (ether ? [ether.toLowerCase()] : [])))],
    ips: all
      .filter(({ devicename }) => !/^(lo|docker|br-|veth|virbr)/.test(devicename))
      .flatMap(({ address, address6 }) => [address, address6])
      .filter((ip): ip is string => Boolean(ip) && !/^(fe80:|169\.254\.|127\.)/i.test(ip!)),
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

export async function readInformation(lab: NasLab): Promise<Information> {
  const info = await rpc<Information>(lab, 'System', 'getInformation');
  if (info.version === undefined) throw new Error('Add this account to the group openmediavault-admin');
  return info;
}

export async function collectSystem(lab: NasLab) {
  const [info, cards] = await Promise.all([
    readInformation(lab),
    maybe(rpc<Card[]>(lab, 'Network', 'enumerateDevices')),
  ]);
  const machine = machineOf(info, cards ?? []);
  return { platform: platformOf(machine), machine };
}

export async function collectServices(lab: NasLab): Promise<{ issue: Draft<typeof issue>[] }> {
  const services = await list<Service>(lab, 'Services', 'getStatus');
  const ill = services.filter(({ enabled, running }) => enabled && !running);
  const known = (await lab.keep.get<Record<string, number>>('stopped')) ?? {};
  const now = Object.fromEntries(ill.map(({ name }) => [name, known[name] ?? Date.now()]));
  if (JSON.stringify(now) !== JSON.stringify(known)) await lab.keep.set('stopped', now);
  return {
    issue: ill.map(({ name, title }) => ({
      id: `service/${name}`,
      name: title,
      machine: SYSTEM,
      level: 'bad',
      why: 'The service is turned on, but does not run',
      since: now[name]!,
      cannot: ['mute', 'unmute', 'resolve'],
    })),
  };
}

export async function readName(lab: NasLab) {
  const { hostname, version } = await readInformation(lab);
  return { name: hostname.split('.')[0], version: versionOf(version), about: 'openmediavault' };
}

export async function power(lab: NasLab, method: 'reboot' | 'shutdown') {
  await rpc(lab, 'System', method, { delay: 0 });
}
