import type { Draft, internet, machine } from '@labstead/sdk';
import type { Row } from '../../_arr/api.ts';
import { numberOf, startOf } from '../../_lan/device.ts';
import { isPublic } from '../../_lan/gateways.ts';
import { ratesOf } from '../../_mesh/traffic.ts';
import { ask, type WrtLab } from './api.ts';

const LOAD_UNIT = 65_536;
const KILO = 1024;

let ticks: { busy: number; all: number } | undefined;
export function cpuOf(text: unknown): number | undefined {
  const line = /^cpu\s+([\d ]+)/m.exec(String(text ?? ''))?.[1];
  if (!line) return undefined;
  const [user = 0, nice = 0, system = 0, idle = 0, wait = 0, ...rest] = line.trim().split(/\s+/).map(Number);
  const all = [user, nice, system, idle, wait, ...rest.slice(0, 3)].reduce((sum, one) => sum + one, 0);
  const now = { busy: all - idle - wait, all };
  const before = ticks;
  ticks = now;
  if (!before || now.all <= before.all) return undefined;
  return Math.min(100, Math.max(0, (100 * (now.busy - before.busy)) / (now.all - before.all)));
}

const isOutside = ({ route, interface: name }: Row) =>
  /^wan/.test(name) || ((route ?? []) as Row[]).some(({ target, mask }) => target === '0.0.0.0' && mask === 0);

export async function collectSystem(lab: WrtLab): Promise<{
  machine: Draft<typeof machine>;
  internet: Draft<typeof internet>[];
}> {
  const [board, info, networks, cards, stat, heat] = await ask(lab, [
    ['system', 'board'],
    ['system', 'info'],
    ['network.interface', 'dump'],
    ['network.device', 'status'],
    ['file', 'read', { path: '/proc/stat' }],
    ['file', 'read', { path: '/sys/devices/virtual/thermal/thermal_zone0/temp' }],
  ]);
  const all = (networks?.interface ?? []) as Row[];
  const lines = all.filter((one) => one.interface !== 'loopback' && isOutside(one));
  const addresses = (list: Row[]) =>
    list.flatMap((one) => (one['ipv4-address'] ?? []) as Row[]).map((one) => one.address);
  const inside = all.filter((one) => one.interface !== 'loopback' && !isOutside(one));
  const wires = Object.entries((cards ?? {}) as Record<string, Row>).filter(([name]) => name !== 'lo');
  const counted = new Set(lines.map((one) => one.l3_device ?? one.device).filter(Boolean));
  const sum = (field: string) =>
    wires
      .filter(([name]) => counted.has(name))
      .reduce((total, [, card]) => total + (numberOf(card.statistics?.[field]) ?? 0), 0);
  const memory = info?.memory ?? {};
  const free = numberOf(memory.available) ?? (numberOf(memory.free) ?? 0) + (numberOf(memory.buffered) ?? 0);
  const degrees = (numberOf(String(heat?.data ?? '').trim()) ?? 0) / 1000;
  const up = lines.filter((one) => one.up);
  return {
    machine: {
      id: 'router',
      name: board?.hostname ?? 'OpenWrt',
      state: 'online',
      type: 'physical',
      shape: lines.length ? 'router' : 'accessPoint',
      cpu: cpuOf(stat?.data),
      load: numberOf(info?.load?.[0]) === undefined ? undefined : Math.round((100 * info!.load[0]) / LOAD_UNIT) / 100,
      memorySize: numberOf(memory.total),
      memoryUsed: memory.total ? memory.total - free : undefined,
      diskSize: info?.root?.total ? info.root.total * KILO : undefined,
      diskUsed: info?.root?.total ? info.root.used * KILO : undefined,
      temperature: degrees > 0 ? degrees : undefined,
      bootedAt: startOf(info?.uptime),
      model: board?.model,
      chip: board?.system,
      os: 'OpenWrt',
      osVersion: board?.release?.version,
      kernel: board?.kernel,
      hostnames: board?.hostname ? [board.hostname] : undefined,
      macs: [
        ...new Set(
          wires.filter(([, card]) => card.type !== 'bridge' && card.macaddr).map(([, card]) => String(card.macaddr)),
        ),
      ],
      ips: addresses(inside),
    },
    internet: lines.length
      ? [
          {
            id: 'internet',
            name: 'Internet',
            state: up.length ? 'online' : 'offline',
            since: up[0] && startOf(up[0].uptime),
            ...(counted.size ? ratesOf('line', sum('tx_bytes'), sum('rx_bytes')) : {}),
            publicIp: addresses(lines).find(isPublic),
          },
        ]
      : [],
  };
}
