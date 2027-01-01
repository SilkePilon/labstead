import type { Draft, issue, machine } from '@labstead/sdk';
import type { Node } from '../live/types.ts';
import type { NodeUsage } from '../live/usage.ts';
import { type Distro, isServer } from './distro.ts';

export const PLATFORM = 'cluster';
const MINUTE = 60_000;

export function typeOf({ provider, labels, system, kernel, name }: Node): 'physical' | 'virtual' | 'container' {
  if (/^(kind|k3s:\/\/k3d-|docker)/.test(provider) || /^K3s (dev|v\d)/.test(system) || name.startsWith('k3d-'))
    return 'container';
  if (labels['feature.node.kubernetes.io/cpu-cpuid.HYPERVISOR'] === 'true' || 'minikube.k8s.io/version' in labels)
    return 'virtual';
  if (/cloud|kvm|azure|aws|gcp|virtual/i.test(kernel)) return 'virtual';
  return /^(?!k3s:|rke2:|k0s|talos:|metal)[a-z][a-z0-9+.-]*:\/\//.test(provider) ? 'virtual' : 'physical';
}

const archs = ['amd64', 'arm64', 'arm'] as const;
const archOf = (arch: string) => archs.find((one) => one === arch) ?? 'other';

const splitSystem = (system: string): { os?: string; osVersion?: string } => {
  const [, name, version] = /^(.*?)[\s(v]*(\d[\w.+-]*)?\)?(?:\s*\(.*)?$/.exec(system) ?? [];
  return { ...(name ? { os: name.trim() } : {}), ...(version ? { osVersion: version } : {}) };
};

export const addressesOf = (node: Node, type?: string): string[] =>
  node.addresses
    .filter((one) => (type ? one.type === type : one.type !== 'Hostname' && !one.type.endsWith('DNS')))
    .map(({ address }) => address);

function stateOf({ ready, created }: Node, now: number): 'online' | 'starting' | 'offline' {
  if (ready === 'yes') return 'online';
  return created && now - created < 3 * MINUTE ? 'starting' : 'offline';
}

const pressureNames: Record<string, string> = {
  MemoryPressure: 'Memory nearly full',
  DiskPressure: 'Disk nearly full',
  PIDPressure: 'Too many processes',
  NetworkUnavailable: 'No network for apps',
};

export function readMachines(
  nodes: Node[],
  usage: ReadonlyMap<string, NodeUsage>,
  _distro: Distro,
  now: number,
): Draft<typeof machine>[] {
  return nodes.map((node) => {
    const type = typeOf(node);
    const load = node.ready === 'yes' ? usage.get(node.name) : undefined;
    const names = [
      node.name,
      node.labels['kubernetes.io/hostname'],
      ...node.addresses.filter((one) => one.type === 'Hostname').map(({ address }) => address),
    ];
    return {
      id: node.name,
      name: node.name,
      state: stateOf(node, now),
      since: node.since,
      type,
      platform: PLATFORM,
      role: isServer(node) ? 'Control plane' : 'Worker',
      ...(load?.cpu !== undefined && node.cores ? { cpu: Math.min(100, (load.cpu / node.cores) * 100) } : {}),
      threads: node.cores,
      memoryUsed: load?.memory,
      memorySize: node.memory ?? 0,
      diskUsed: load?.diskUsed,
      diskSize: load?.diskSize ?? node.disk,
      download: load?.download,
      upload: load?.upload,
      takesApps: !node.cordoned,
      arch: archOf(node.arch),
      ...(type === 'container' ? {} : splitSystem(node.system)),
      kernel: node.kernel || undefined,
      machineId: type === 'container' ? undefined : node.machineId || undefined,
      uuid: type === 'container' ? undefined : node.uuid || undefined,
      hostnames: [...new Set(names.filter((name): name is string => Boolean(name)))],
      ips: addressesOf(node),
      ...(type === 'container' ? { cannot: ['reboot', 'shutdown'] } : {}),
    };
  });
}

export const readPressures = (nodes: Node[], now: number): Draft<typeof issue>[] =>
  nodes
    .filter(({ ready }) => ready === 'yes')
    .flatMap((node) =>
      node.pressures.map(({ type, since }) => ({
        id: `${node.name}/${type}`,
        name: `${pressureNames[type] ?? type} on ${node.name}`,
        machine: node.name,
        level: 'look' as const,
        why:
          type === 'DiskPressure'
            ? 'Unused images are deleted and pods may be evicted'
            : type === 'MemoryPressure'
              ? 'Pods may be evicted'
              : undefined,
        since: since ?? now,
      })),
    );
