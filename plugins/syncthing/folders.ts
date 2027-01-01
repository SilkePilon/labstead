import type { Draft, device, issue, syncFolder } from '@labstead/sdk';
import { type Any, cap, MINUTE, many, pageAt, type Row, timeOf } from '../_media/api.ts';

interface Folder {
  id: string;
  label: string;
  type: string;
  paused: boolean;
  devices: { deviceID: string }[];
}
interface Device {
  deviceID: string;
  name: string;
  paused: boolean;
}
interface Connection {
  connected: boolean;
  paused: boolean;
  isLocal: boolean;
  address: string;
  type: string;
  clientVersion: string;
}
type Connections = Record<string, Connection>;

const CONFLICT = /\.sync-conflict-\d{8}-\d{6}/;
const SINCE = 'since';
const busyStates = /^(syncing|sync-preparing|sync-waiting)$/;
const FRESH = 4 * MINUTE;
const statuses = new Map<string, { at: number; status: Row }>();
const changed = new Set<string>();
let id = '';

export const ownId = async (lab: Any) => {
  id ||= String((await lab.get<Row>('/rest/system/status')).myID);
  return id;
};
export const markChanged = (folder: string) => changed.add(folder);
export const forget = () => statuses.clear();

async function statusOf(lab: Any, folder: string) {
  const known = statuses.get(folder);
  if (known && !changed.has(folder) && Date.now() - known.at < FRESH) return known.status;
  changed.delete(folder);
  const status = await lab.get<Row>('/rest/db/status', { query: { folder }, timeout: '20s' });
  statuses.set(folder, { at: Date.now(), status });
  return status;
}

const problemOf = (folder: Folder, status: Row, online: number) => {
  if (status.error) return cap(String(status.error)).slice(0, 160);
  if (status.pullErrors > 0) return `${many(status.pullErrors, 'item')} cannot be synced`;
  if (!status.needTotalItems) return undefined;
  if (folder.type === 'sendonly') return `${many(status.needTotalItems, 'change')} of other devices not taken over`;
  return online ? undefined : 'No other device is online';
};

export async function collectFolders(lab: Any): Promise<Draft<typeof syncFolder>[]> {
  const [me, folders, connections, stats] = await Promise.all([
    ownId(lab),
    lab.get<Folder[]>('/rest/config/folders'),
    lab.get<{ connections: Connections }>('/rest/system/connections').then((answer) => answer.connections),
    lab.get<Record<string, Row>>('/rest/stats/folder'),
  ]);
  return Promise.all(
    folders.map(async (folder) => {
      const others = folder.devices.filter(({ deviceID }) => deviceID !== me);
      const base = {
        id: folder.id,
        name: folder.label || folder.id,
        devices: others.length + 1,
        syncedAt: timeOf(stats[folder.id]?.lastFile?.at),
        link: pageAt(lab, '/'),
      };
      if (folder.paused) return { ...base, state: 'paused' as const, cannot: ['pause', 'sync'] };
      const status = await statusOf(lab, folder.id);
      const online = others.filter(({ deviceID }) => connections[deviceID]?.connected).length;
      const isBusy = busyStates.test(status.state);
      const problem = isBusy ? undefined : problemOf(folder, status, online);
      const isBehind = problem !== undefined || status.needTotalItems > 0;
      return {
        ...base,
        state: isBusy ? ('syncing' as const) : isBehind ? ('outOfSync' as const) : ('synced' as const),
        size: status.globalBytes,
        items: status.globalFiles,
        left: status.needBytes,
        problem: problem ?? (isBehind && !isBusy ? `${many(status.needTotalItems, 'item')} to sync` : undefined),
        cannot: ['resume'],
      };
    }),
  );
}

export async function collectDevices(lab: Any): Promise<Draft<typeof device>[]> {
  const [me, devices, folders, { connections }, stats] = await Promise.all([
    ownId(lab),
    lab.get<Device[]>('/rest/config/devices'),
    lab.get<Folder[]>('/rest/config/folders'),
    lab.get<{ connections: Connections }>('/rest/system/connections'),
    lab.get<Record<string, Row>>('/rest/stats/device'),
  ]);
  return devices
    .filter(({ deviceID }) => deviceID !== me)
    .map(({ deviceID, name, paused }) => {
      const link = connections[deviceID];
      const isOnline = link?.connected === true;
      const isRelayed = link?.type.startsWith('relay') === true;
      const ip = /^\[?([^\]]+?)\]?:\d+$/.exec(link?.address ?? '')?.[1];
      return {
        id: deviceID,
        name: name || deviceID.slice(0, 7),
        state: isOnline ? 'online' : 'offline',
        connection: isOnline ? (isRelayed ? 'relayed' : 'direct') : undefined,
        lastSeenAt: isOnline ? Date.now() : timeOf(stats[deviceID]?.lastSeen),
        version: link?.clientVersion.replace(/^v/, '') || undefined,
        shares: folders
          .filter((folder) => folder.devices.some((one) => one.deviceID === deviceID))
          .map((folder) => folder.label || folder.id),
        ips: isOnline && link.isLocal && !isRelayed && ip ? [ip] : undefined,
        cannot: [paused ? 'pause' : 'resume'],
        link: pageAt(lab, '/'),
      };
    });
}

export async function collectConflicts(lab: Any): Promise<Draft<typeof issue>[]> {
  const events = await lab.get<{ data: Row }[] | null>('/rest/events/disk', { query: { since: 0, timeout: 1 } });
  const open = new Map<string, { name: string; paths: Set<string> }>();
  for (const { data } of events ?? []) {
    if (data.type !== 'file' || !CONFLICT.test(data.path)) continue;
    const folder = open.get(data.folder) ?? { name: data.label || data.folder, paths: new Set() };
    if (data.action === 'deleted') folder.paths.delete(data.path);
    else folder.paths.add(data.path);
    open.set(data.folder, folder);
  }
  const found = [...open].filter(([, { paths }]) => paths.size > 0);
  const before = (await lab.keep.get<Record<string, number>>(SINCE)) ?? {};
  const since = Object.fromEntries(found.map(([folder]) => [folder, before[folder] ?? Date.now()]));
  if (Object.keys(since).join() !== Object.keys(before).join()) await lab.keep.set(SINCE, since);
  return found.map(([folder, { name, paths }]) => ({
    id: `conflict-${folder}`,
    name: `${many(paths.size, 'conflict')} in ${name}`,
    level: 'look',
    why: 'A file was changed on two devices at once, both versions are kept',
    count: paths.size,
    since: since[folder]!,
    link: pageAt(lab, '/'),
  }));
}
