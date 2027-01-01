import type { Draft, device } from '@labstead/sdk';
import type { Row } from '../../_arr/api.ts';
import { macOf, numberOf, signalOf } from '../../_lan/device.ts';
import { joinLeases, type Lease, type Neighbor } from '../../_lan/leases.ts';
import { ratesOf } from '../../_mesh/traffic.ts';
import { ask, type Call, command, type WrtLab } from './api.ts';

type Device = Draft<typeof device>;
const LIST_AGE = 10 * 60_000;
interface Station {
  access: string;
  name?: string;
  signal?: number;
  received?: number;
  sent?: number;
}
interface Near extends Neighbor {
  card: string;
  isHere: boolean;
}

export function neighborsOf(text: unknown): Near[] {
  return String(text ?? '')
    .split('\n')
    .flatMap((line) => {
      const [, ip, card, mac, state] = /^(\S+) dev (\S+) lladdr (\S+) .*?([A-Z]+)\s*$/.exec(line.trim()) ?? [];
      if (!ip || !card || !mac || ip.startsWith('fe80:')) return [];
      return [{ ip, card, mac, isHere: /REACHABLE|DELAY|PROBE/.test(state!) }];
    });
}

const ENTRY = 16;
const LOCAL = 7;
export function forwardedOf(data: unknown): string[] {
  const bytes = Uint8Array.from(atob(String(data ?? '')), (letter) => letter.charCodeAt(0));
  return Array.from({ length: Math.floor(bytes.length / ENTRY) }, (_, index) => {
    const entry = bytes.subarray(index * ENTRY, (index + 1) * ENTRY);
    return entry[LOCAL]
      ? undefined
      : macOf(Array.from(entry.subarray(0, 6), (byte) => byte.toString(16).padStart(2, '0')).join(':'));
  }).filter((mac) => mac !== undefined);
}

interface Layout {
  at: number;
  wifi: string[];
  cards: Set<string>;
  bridges: string[];
}
let layout: Layout | undefined;
async function layoutOf(lab: WrtLab): Promise<Layout> {
  if (layout && Date.now() - layout.at < LIST_AGE) return layout;
  const [radios, networks, wires] = await ask(lab, [
    ['iwinfo', 'devices'],
    ['network.interface', 'dump'],
    ['network.device', 'status'],
  ]);
  const inside = ((networks?.interface ?? []) as Row[]).filter((one) => !/^(wan|loopback)/.test(one.interface));
  const cards = new Set(inside.map((one) => String(one.l3_device ?? one.device)));
  layout = {
    at: Date.now(),
    wifi: (radios?.devices ?? []) as string[],
    cards,
    bridges: Object.entries((wires ?? {}) as Record<string, Row>)
      .filter(([name, { type }]) => type === 'bridge' && [...cards].some((card) => card.split('.')[0] === name))
      .map(([name]) => name),
  };
  return layout;
}
function stationsOf(names: string[], lists: (Row | undefined)[], clients: (Row | undefined)[]): Map<string, Station> {
  const all = new Map<string, Station>();
  names.forEach((access, index) => {
    const details = (clients[index]?.clients ?? {}) as Record<string, Row>;
    const counted = new Map(Object.entries(details).map(([mac, one]) => [macOf(mac), one]));
    for (const row of (lists[index]?.results ?? []) as Row[]) {
      const mac = macOf(row.mac);
      if (!mac) continue;
      const bytes = counted.get(mac)?.bytes ?? {};
      const [received, sent] = [numberOf(bytes.rx), numberOf(bytes.tx)];
      all.set(mac, { access, signal: numberOf(row.signal), received, sent });
    }
  });
  return all;
}

const access = new Map<string, string>();
export async function collectDevices(lab: WrtLab): Promise<{ device: Device[] }> {
  const { wifi: names, cards, bridges } = await layoutOf(lab);
  const calls: Call[] = [
    ['luci-rpc', 'getDHCPLeases'],
    ['luci-rpc', 'getHostHints'],
    ['file', 'exec', { command: '/sbin/ip', params: ['neigh', 'show'] }],
    ...names.map((one): Call => ['iwinfo', 'assoclist', { device: one }]),
    ...names.map((one): Call => [`hostapd.${one}`, 'get_clients']),
    ...bridges.map(
      (one): Call => ['file', 'read', { path: `/sys/devices/virtual/net/${one}/brforward`, base64: true }],
    ),
  ];
  const [leases, hints, neighbors, ...rest] = await ask(lab, calls);
  const stations = stationsOf(names, rest.slice(0, names.length), rest.slice(names.length, 2 * names.length));
  const seen = new Set(rest.slice(2 * names.length).flatMap((table) => forwardedOf(table?.data)));
  const near: Neighbor[] = neighborsOf(neighbors?.stdout)
    .filter(({ card, mac, isHere }) => cards.has(card) && (isHere || seen.has(macOf(mac)!)))
    .map(({ ip, mac }) => ({ ip, mac }));
  const named = new Set(near.map(({ mac }) => macOf(mac)));
  for (const mac of seen) if (!named.has(mac)) near.push({ mac });
  for (const mac of stations.keys()) near.push({ mac });
  const known: Lease[] = ((leases?.dhcp_leases ?? []) as Row[]).map((row) => ({
    ...{ mac: row.macaddr, ip: row.ipaddr, host: row.hostname },
  }));
  const hosts = new Map(Object.entries((hints ?? {}) as Record<string, Row>).map(([mac, host]) => [macOf(mac), host]));
  for (const one of near) {
    const host = hosts.get(macOf(one.mac));
    one.host = host?.name;
    one.ip ??= host?.ipaddrs?.[0];
  }
  access.clear();
  return {
    device: joinLeases(near, known).map((one): Device => {
      const station = stations.get(one.id);
      if (!station) return { ...one, network: one.state === 'online' ? 'cable' : undefined, cannot: ['reconnect'] };
      access.set(one.id, station.access);
      const { received, sent } = station;
      return {
        ...one,
        network: 'wifi',
        signal: signalOf(station.signal),
        ...(received !== undefined && sent !== undefined ? ratesOf(one.id, received, sent) : {}),
      };
    }),
  };
}

export async function reconnect(lab: WrtLab, mac: string): Promise<void> {
  const name = access.get(mac);
  if (!name) throw new Error('This device is not on Wi-Fi');
  await command(lab, [`hostapd.${name}`, 'del_client', { addr: mac, reason: 5, deauth: true, ban_time: 0 }]);
  lab.refresh('devices');
}
