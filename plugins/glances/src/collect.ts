import type { Draft, machine } from '@labstead/sdk';
import { type GlancesLab, read, readList } from './api.ts';
import { diskOf, type FileSystem, heatOf, type Network, type Sensor, speedOf, uptimeOf } from './facts.ts';

type Machine = Draft<typeof machine>;
interface System {
  hostname: string;
  os_name?: string;
  os_version?: string;
  linux_distro?: string;
}
interface Basics {
  name: string;
  facts: Partial<Machine>;
  at: number;
}

const BASICS_MS = 5 * 60_000;
const madeUp = /^[0-9a-f]{12}$/;
const containerNetwork = /^172\.(1[6-9]|2\d|3[01])\./;
let basics: Basics | undefined;

const hostOf = (address: string) =>
  /^(?:[a-z]+:\/\/)?(\[[^\]]+\]|[^:/]+)/i.exec(address)?.[1]?.replace(/^\[|\]$/g, '') ?? '';
const isIp = (host: string) =>
  (/^\d+\.\d+\.\d+\.\d+$/.test(host) && !host.startsWith('127.')) || /^[^:]+:.*[^:]$/.test(host);

async function readBasics(lab: GlancesLab): Promise<Basics> {
  if (basics && Date.now() - basics.at < BASICS_MS) return basics;
  const [system, systems, ip, uptime, look] = await Promise.all([
    read<System>(lab, 'system'),
    readList<FileSystem>(lab, 'fs'),
    read<{ address?: string }>(lab, 'ip'),
    read<string | { seconds: number }>(lab, 'uptime'),
    read<{ cpu_name?: string }>(lab, 'quicklook'),
  ]);
  const host = hostOf(lab.config.address);
  const hostname = system?.hostname.split('.')[0] ?? '';
  const named = hostname && !madeUp.test(hostname) ? hostname : undefined;
  const distro = /^(.*?)(?: GNU\/Linux| Linux)? (\d[\w.]*)/.exec(system?.linux_distro ?? '');
  const ips = [isIp(host) ? host : undefined, ip?.address].filter(
    (one): one is string => Boolean(one) && (one === host || !containerNetwork.test(one!)),
  );
  const ago = uptimeOf(uptime);
  basics = {
    at: Date.now(),
    name: named ?? host,
    facts: {
      hostnames: named ? [named] : [],
      ips: [...new Set(ips)],
      os: distro?.[1] ?? system?.linux_distro ?? system?.os_name,
      osVersion: distro?.[2],
      kernel: system?.os_name === 'Linux' ? system.os_version : undefined,
      chip: look?.cpu_name || undefined,
      bootedAt: ago === undefined ? undefined : Date.now() - ago,
      ...diskOf(systems),
    },
  };
  return basics;
}

const present = (value: number | null | undefined) => value ?? undefined;
const isBlank = (cpu: { total: number | null; idle?: number | null } | undefined) => cpu?.total === 0 && cpu.idle === 0;

export async function collectMachine(lab: GlancesLab) {
  const [{ name, facts }, cpu, memory, swap, load, networks, sensors, gpus] = await Promise.all([
    readBasics(lab),
    read<{ total: number | null; idle?: number | null; cpucore?: number }>(lab, 'cpu'),
    read<{ total: number; available?: number; used: number }>(lab, 'mem'),
    read<{ total: number; used: number }>(lab, 'memswap'),
    read<{ min1?: number | null }>(lab, 'load'),
    readList<Network>(lab, 'network'),
    readList<Sensor>(lab, 'sensors'),
    readList<{ proc?: number | null }>(lab, 'gpu'),
  ]);
  const busy = gpus.map(({ proc }) => proc).filter((proc): proc is number => typeof proc === 'number');
  return {
    machine: {
      id: 'machine',
      name,
      state: 'online' as const,
      type: 'physical' as const,
      ...facts,
      cpu: isBlank(cpu) ? undefined : present(cpu?.total),
      threads: cpu?.cpucore,
      load: present(load?.min1),
      memorySize: memory?.total,
      memoryUsed: memory && (memory.available === undefined ? memory.used : memory.total - memory.available),
      ...(swap?.total ? { swapSize: swap.total, swapUsed: swap.used } : {}),
      temperature: heatOf(sensors),
      gpu: busy.length > 0 ? Math.max(...busy) : undefined,
      download: speedOf(networks, 'recv'),
      upload: speedOf(networks, 'sent'),
    },
  };
}
