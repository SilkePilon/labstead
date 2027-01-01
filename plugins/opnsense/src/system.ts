import type { Draft, machine } from '@labstead/sdk';
import { numberOf, startOf } from '../../_lan/device.ts';
import { bytesOf, cardsOf, read, type SenseLab } from './api.ts';

const SLOW_AGE = 10 * 60_000;
const SECOND_SAMPLE = 2;

export const secondsOf = (uptime: unknown) => {
  const [, days = '0', hours, minutes, seconds] = /(?:(\d+)\s\D+)?(\d+):(\d+):(\d+)/.exec(String(uptime)) ?? [];
  return hours === undefined
    ? undefined
    : ((Number(days) * 24 + Number(hours)) * 60 + Number(minutes)) * 60 + Number(seconds);
};

async function cpuOf(lab: SenseLab): Promise<number | undefined> {
  let count = 0;
  for await (const { data } of lab.events('/api/diagnostics/cpu_usage/stream', { timeout: '8s' })) {
    if (++count === SECOND_SAMPLE) return numberOf((JSON.parse(data) as { total?: number }).total);
  }
  return undefined;
}

interface Slow {
  at: number;
  name: string;
  version: string;
  kernel?: string;
  chip?: string;
  disk: { used?: number; size?: number };
}
let slow: Slow | undefined;
export const forgetIdentity = () => {
  slow = undefined;
};
export async function identityOf(lab: SenseLab): Promise<Slow> {
  if (slow && Date.now() - slow.at < SLOW_AGE) return slow;
  const [about, chip, storage] = await Promise.all([
    read<{ name: string; versions: string[] }>(lab, 'diagnostics/system/system_information'),
    read<string[]>(lab, 'diagnostics/cpu_usage/get_c_p_u_type'),
    read<{ devices?: Record<string, string>[] }>(lab, 'diagnostics/system/system_disk'),
  ]);
  if (!Array.isArray(about.versions)) throw new Error('This version is too old, 24.7 or newer is needed');
  const root = storage.devices?.find(({ mountpoint }) => mountpoint === '/');
  slow = {
    at: Date.now(),
    name: about.name,
    version: /\s(\d[\w.]*)/.exec(about.versions[0] ?? '')?.[1] ?? '',
    kernel: /FreeBSD (\S+)/.exec(about.versions[1] ?? '')?.[1],
    chip: chip[0]?.replace(/\s*\(\d+ cores.*$/, ''),
    disk: { size: bytesOf(root?.blocks), used: bytesOf(root?.used) },
  };
  return slow;
}

interface Heat {
  type: string;
  temperature: string;
}
const heatOf = (sensors: Heat[] | undefined) => {
  const all = (sensors ?? []).map(({ type, temperature }) => ({ type, value: numberOf(temperature) ?? 0 }));
  const cores = all.filter(({ type }) => type === 'cpu' || type === 'amd');
  const highest = Math.max(0, ...(cores.length ? cores : all).map(({ value }) => value));
  return highest > 0 ? highest : undefined;
};

export async function collectSystem(lab: SenseLab): Promise<{ machine: Draft<typeof machine> }> {
  const [about, time, resources, sensors, cpu, cards] = await Promise.all([
    identityOf(lab),
    read(lab, 'diagnostics/system/system_time'),
    read(lab, 'diagnostics/system/system_resources'),
    read<Heat[]>(lab, 'diagnostics/system/system_temperature'),
    cpuOf(lab),
    cardsOf(lab),
  ]);
  const memory = resources.memory ?? {};
  const used = numberOf(memory.used);
  const inside = cards.filter(({ isOutside }) => !isOutside);
  return {
    machine: {
      id: 'firewall',
      name: about.name.split('.')[0] || about.name,
      state: 'online',
      type: 'physical',
      shape: 'router',
      cpu,
      load: numberOf(String(time.loadavg).split(',')[0]),
      memoryUsed: used === undefined ? undefined : Math.max(0, used - (numberOf(memory.arc) ?? 0)),
      memorySize: numberOf(memory.total),
      diskUsed: about.disk.used,
      diskSize: about.disk.size,
      temperature: heatOf(sensors),
      bootedAt: startOf(secondsOf(time.uptime)),
      chip: about.chip,
      os: 'OPNsense',
      osVersion: about.version,
      kernel: about.kernel,
      hostnames: [about.name],
      macs: [...new Set(cards.flatMap(({ mac }) => mac ?? []))],
      ips: inside.flatMap(({ ips }) => ips).filter((ip) => !ip.startsWith('fe80')),
    },
  };
}
