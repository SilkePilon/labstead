import { readIfAllowed } from './api.ts';
import type { MachineFacts } from './memory.ts';
import type { ProxmoxLab } from './options.ts';

interface Result<T> {
  result: T;
}
interface System {
  name?: string;
  'pretty-name'?: string;
  'version-id'?: string;
  'kernel-release'?: string;
  machine?: string;
}
interface Card {
  name: string;
  'hardware-address'?: string;
  'ip-addresses'?: { 'ip-address': string }[];
}
interface FileSystem {
  name: string;
  type: string;
  'total-bytes'?: number;
  'used-bytes'?: number;
}

const archs: Record<string, 'amd64' | 'arm64' | 'arm'> = { x86_64: 'amd64', aarch64: 'arm64', armv7l: 'arm' };
export const archOf = (machine: string | undefined) => (machine ? (archs[machine] ?? 'other') : undefined);

const notOwn = /^(squashfs|iso9660|udf|CDFS|UDF|tmpfs|overlay|nfs4?|cifs|fuse\..*|9p|virtiofs)$/i;
export const isPublicAddress = (address: string) => !/^(127\.|::1$|fe80:|169\.254\.)/i.test(address);

function spaceOf(systems: FileSystem[]): Pick<MachineFacts, 'diskUsed' | 'diskSize'> {
  const own = new Map(
    systems.filter((one) => one['total-bytes'] && !notOwn.test(one.type)).map((one) => [one.name, one]),
  );
  if (own.size === 0) return {};
  const sum = (key: 'total-bytes' | 'used-bytes') => [...own.values()].reduce((all, one) => all + (one[key] ?? 0), 0);
  return { diskUsed: sum('used-bytes'), diskSize: sum('total-bytes') };
}

const ASK_AGAIN = 5 * 60_000;
const silentUntil = new Map<string, number>();

export async function askAgent(lab: ProxmoxLab, path: string, macs: string[]): Promise<MachineFacts | undefined> {
  const ask = async <T>(name: string) =>
    (await readIfAllowed<Result<T>>(lab, `${path}/agent/${name}`, {}, '6s'))?.result;
  if (Date.now() < (silentUntil.get(path) ?? 0)) return undefined;
  const system = await ask<System>('get-osinfo');
  if (!system) {
    silentUntil.set(path, Date.now() + ASK_AGAIN);
    return undefined;
  }
  const [host, cards = [], disks = []] = await Promise.all([
    ask<{ 'host-name': string }>('get-host-name'),
    ask<Card[]>('network-get-interfaces'),
    ask<FileSystem[]>('get-fsinfo'),
  ]);
  const real = new Set(macs.map((mac) => mac.toLowerCase()));
  const ips = cards
    .filter((card) => real.has(card['hardware-address']?.toLowerCase() ?? ''))
    .flatMap((card) => (card['ip-addresses'] ?? []).map((address) => address['ip-address']))
    .filter(isPublicAddress);
  return {
    ...(host ? { hostnames: [host['host-name']] } : {}),
    ...(ips.length > 0 ? { ips } : {}),
    os: system.name ?? system['pretty-name'],
    osVersion: system['version-id'],
    kernel: system['kernel-release'],
    arch: archOf(system.machine),
    ...spaceOf(disks),
  };
}
