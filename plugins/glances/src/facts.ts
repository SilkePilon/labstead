import type { Draft, machine } from '@labstead/sdk';

type Machine = Draft<typeof machine>;
export interface Network {
  interface_name: string;
  bytes_recv?: number | null;
  bytes_sent?: number | null;
  bytes_recv_rate_per_sec?: number | null;
  bytes_sent_rate_per_sec?: number | null;
  bytes_recv_cumul?: number;
  time_since_update?: number;
  rx?: number;
  tx?: number;
}
export interface FileSystem {
  device_name: string;
  fs_type: string;
  mnt_point: string;
  size: number;
  used: number;
  free: number;
}
export interface Sensor {
  label: string;
  unit: string;
  value: number | null;
  type: string;
}

const inner = /^(lo|docker|br-|veth|cni|flannel|cali|cilium|lxc|virbr|kube|podman|fwbr|fwpr|fwln|tap|tun|wg|tailscale)/;
const elsewhere = /^(nfs|cifs|smb|fuse|overlay|squashfs|tmpfs|devtmpfs|autofs|9p|iso9660|ramfs)/;
const processor = /^(core \d|package|tctl|tdie|tccd|cpu|k10temp|coretemp|soc|x86_pkg_temp)/i;

const perSecond = (network: Network, way: 'recv' | 'sent'): number | undefined => {
  const rate = network[`bytes_${way}_rate_per_sec`];
  if (rate !== undefined) return rate ?? undefined;
  const value = network[`bytes_${way}`];
  if (value !== undefined) return value ?? undefined;
  const old = way === 'recv' ? network.rx : network.tx;
  return old === undefined || !network.time_since_update ? undefined : old / network.time_since_update;
};

export function speedOf(networks: Network[], way: 'recv' | 'sent'): number | undefined {
  const speeds = networks.filter((one) => !inner.test(one.interface_name)).map((one) => perSecond(one, way));
  const known = speeds.filter((speed) => speed !== undefined);
  return known.length === 0 ? undefined : known.reduce((sum, speed) => sum + speed, 0);
}

export function diskOf(systems: FileSystem[]): Pick<Machine, 'diskUsed' | 'diskSize'> {
  const disks = new Map<string, { used: number; free: number }>();
  const seen = new Set<string>();
  for (const { device_name: device, fs_type: type, size, used, free } of systems) {
    if (!size || elsewhere.test(type) || seen.has(device)) continue;
    seen.add(device);
    const name = type === 'zfs' ? device.split('/')[0]! : device;
    const disk = disks.get(name) ?? { used: 0, free: 0 };
    disks.set(name, { used: disk.used + used, free: type === 'zfs' ? Math.max(disk.free, free) : size - used });
  }
  if (disks.size === 0) return {};
  const all = [...disks.values()];
  const diskUsed = all.reduce((sum, { used }) => sum + used, 0);
  return { diskUsed, diskSize: diskUsed + all.reduce((sum, { free }) => sum + free, 0) };
}

export function heatOf(sensors: Sensor[]): number | undefined {
  const values = sensors
    .filter(({ type, label }) => type.startsWith('temperature') && processor.test(label))
    .map(({ value, unit }) => (value && unit === 'F' ? ((value - 32) * 5) / 9 : value))
    .filter((value): value is number => typeof value === 'number' && value > 0);
  return values.length === 0 ? undefined : Math.max(...values);
}

export function uptimeOf(answer: string | { seconds: number } | undefined): number | undefined {
  if (answer === undefined) return undefined;
  if (typeof answer === 'object') return answer.seconds * 1000;
  const [, days = '0', hours, minutes, seconds] = /^(?:(\d+) days?, )?(\d+):(\d\d):(\d\d)/.exec(answer) ?? [];
  if (hours === undefined) return undefined;
  return (Number(days) * 86_400 + Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)) * 1000;
}
