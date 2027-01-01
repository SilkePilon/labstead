import type { Draft, volume } from '@labstead/sdk';
import { memory } from './memory.ts';
import { nodeId } from './places.ts';
import type { NodeEntry, StorageEntry } from './shapes.ts';

const remote = new Set(['nfs', 'cifs', 'rbd', 'cephfs', 'glusterfs', 'iscsi', 'iscsidirect', 'zfs', 'pbs', 'esxi']);
const hidden = new Set(['pbs', 'esxi', 'iscsi', 'iscsidirect']);
const types: Record<string, 'volume' | 'folder' | 'share' | 'dataset'> = {
  dir: 'folder',
  btrfs: 'folder',
  nfs: 'share',
  cifs: 'share',
  cephfs: 'share',
  glusterfs: 'share',
  zfspool: 'dataset',
  zfs: 'dataset',
};
const METADATA_LIMIT = 80;

export const zpoolOf = (storage: string): string | undefined => {
  const config = memory.storages.get(storage);
  if (config) return config.type === 'zfspool' ? config.pool?.split('/')[0] : undefined;
  return storage === 'local-zfs' ? 'rpool' : undefined;
};

function thinOf(node: string, storage: string) {
  const config = memory.storages.get(storage);
  return config?.type === 'lvmthin' ? memory.thin.get(`${node}/${config.vgname}/${config.thinpool}`) : undefined;
}

function pathOf(storage: string): string | undefined {
  const config = memory.storages.get(storage);
  if (!config) return undefined;
  if (config.server) return `${config.server}:${config.export ?? config.share ?? ''}`;
  if (config.vgname) return config.thinpool ? `${config.vgname}/${config.thinpool}` : config.vgname;
  return config.path ?? config.pool;
}

function healthOf(entry: StorageEntry): Pick<Draft<typeof volume>, 'state' | 'problem'> {
  if (entry.status !== 'available') return { state: 'failed', problem: 'Not reachable' };
  const metadata = thinOf(entry.node, entry.storage)?.metadata ?? 0;
  return metadata > METADATA_LIMIT
    ? { state: 'degraded', problem: `Metadata is ${Math.round(metadata)}% full` }
    : { state: 'healthy' };
}

export function volumesOf(entries: StorageEntry[], nodes: NodeEntry[]): Draft<typeof volume>[] {
  const online = new Set(nodes.filter(({ status }) => status === 'online').map(({ node }) => node));
  const many = nodes.length > 1;
  const volumes = new Map<string, Draft<typeof volume>>();
  for (const entry of entries) {
    const config = memory.storages.get(entry.storage);
    if (hidden.has(entry.plugintype ?? '') || config?.disable || !online.has(entry.node)) continue;
    const shared = Boolean(entry.shared);
    const id = shared ? `storage/${entry.storage}` : `storage/${entry.node}/${entry.storage}`;
    if (volumes.get(id)?.state === 'healthy') continue;
    const zpool = zpoolOf(entry.storage);
    volumes.set(id, {
      id,
      name: many && !shared ? `${entry.storage} on ${entry.node}` : entry.storage,
      ...healthOf(entry),
      ...(shared ? {} : { machine: nodeId(entry.node) }),
      ...(entry.maxdisk ? { used: entry.disk ?? 0, size: entry.maxdisk } : {}),
      type: types[entry.plugintype ?? ''] ?? 'volume',
      path: pathOf(entry.storage),
      ...(zpool ? { pool: `zfs/${entry.node}/${zpool}` } : {}),
      shared,
    });
  }
  return [...volumes.values()];
}

interface Share {
  used: number;
  free: number;
}
export function spaceOf(node: NodeEntry, entries: StorageEntry[]): { diskUsed?: number; diskSize?: number } {
  if (!node.maxdisk) return {};
  const local = entries.filter(
    (entry) =>
      entry.node === node.node && !entry.shared && !remote.has(entry.plugintype ?? '') && Boolean(entry.maxdisk),
  );
  const onZfs = local.some(({ storage }) => zpoolOf(storage) === 'rpool');
  const spaces = new Map<string, Share>([
    [onZfs ? 'zpool rpool' : `folder ${node.maxdisk}`, { used: node.disk ?? 0, free: node.maxdisk - (node.disk ?? 0) }],
  ]);
  for (const { storage, plugintype, disk = 0, maxdisk = 0 } of local) {
    const config = memory.storages.get(storage);
    if (plugintype === 'lvm' && config?.vgname === 'pve') continue;
    const free = maxdisk - disk;
    const zpool = zpoolOf(storage);
    if (plugintype === 'zfspool') {
      const key = `zpool ${zpool ?? storage}`;
      const known = spaces.get(key);
      spaces.set(key, known ? { used: known.used + disk, free: Math.min(known.free, free) } : { used: disk, free });
      continue;
    }
    const folder = plugintype === 'dir' || plugintype === 'btrfs';
    if (folder && onZfs && Math.abs(maxdisk - node.maxdisk) < node.maxdisk / 100) continue;
    const key = folder ? `folder ${maxdisk}` : `volume ${pathOf(storage) ?? storage}`;
    if (!spaces.has(key)) spaces.set(key, { used: disk, free });
  }
  const all = [...spaces.values()];
  const diskUsed = all.reduce((sum, { used }) => sum + used, 0);
  return { diskUsed, diskSize: diskUsed + all.reduce((sum, { free }) => sum + free, 0) };
}
