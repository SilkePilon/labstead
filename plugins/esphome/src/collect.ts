import type { Draft } from '@labstead/sdk';
import type { device, update } from '@labstead/sdk/kinds';
import { type BuilderLab, pageAt } from './options.ts';

export interface Node {
  name: string;
  friendly_name?: string | null;
  configuration: string;
  address?: string | null;
  target_platform?: string | null;
  deployed_version?: string | null;
  current_version?: string | null;
  network?: string;
  ip_addresses?: string[];
  mac_address?: string;
  offline_seconds?: number | null;
}
type UpdateItem = Draft<typeof update>;
type Pings = Record<string, boolean | null>;

const networks: Record<string, 'wifi' | 'cable'> = { wifi: 'wifi', ethernet: 'cable' };
const levels = ['major', 'minor', 'patch'] as const;

const numbers = (version: string) => version.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
export const firstChange = (from: string, to: string) => {
  const [old, next] = [numbers(from), numbers(to)];
  const place = next.findIndex((part, index) => part !== (old[index] ?? 0));
  return place < 0
    ? undefined
    : { size: levels[place] ?? ('build' as const), isNewer: next[place]! > (old[place] ?? 0) };
};
const notesOf = (version: string) => `https://esphome.io/changelog/${version.replace(/^(\d+\.\d+)\..*$/, '$1')}.0/`;
const nameOf = ({ friendly_name, name }: Node) => friendly_name || name;

const deviceItem = (node: Node, isOnline: boolean, link: string): Draft<typeof device> => ({
  id: node.configuration,
  name: nameOf(node),
  link,
  state: isOnline ? 'online' : 'offline',
  type: 'smart',
  network: networks[node.network ?? ''],
  os: node.target_platform ? `ESPHome on ${node.target_platform.toUpperCase()}` : 'ESPHome',
  version: node.deployed_version || undefined,
  lastSeenAt:
    isOnline || node.offline_seconds == null ? undefined : Math.round(Date.now() - node.offline_seconds * 1000),
  hostnames: node.address ? [node.address] : undefined,
  ips: node.ip_addresses?.length ? node.ip_addresses : undefined,
  macs: node.mac_address ? [node.mac_address] : undefined,
});

function updateItem(node: Node, isOnline: boolean, link: string): UpdateItem[] {
  const { deployed_version: installed, current_version: available } = node;
  const change = installed && available ? firstChange(installed, available) : undefined;
  if (!change?.isNewer) return [];
  return [
    {
      id: node.configuration,
      name: nameOf(node),
      link,
      state: 'ready',
      type: 'firmware',
      installed: installed!,
      available: available!,
      size: change.size,
      source: 'ESPHome',
      notesLink: notesOf(available!),
      needs: ['build', 'restart'],
      undo: false,
      ...(isOnline ? {} : { cannot: ['updates'] }),
    },
  ];
}

export async function collectNodes(lab: BuilderLab) {
  const [{ configured }, pings] = await Promise.all([
    lab.get<{ configured: Node[] }>('/devices'),
    lab.get<Pings>('/ping'),
  ]);
  const link = pageAt(lab, '/');
  const isOnline = ({ configuration }: Node) => pings[configuration] === true;
  return {
    device: configured.map((node) => deviceItem(node, isOnline(node), link)),
    update: configured.flatMap((node) => updateItem(node, isOnline(node), link)),
  };
}
