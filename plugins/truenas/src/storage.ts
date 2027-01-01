import type { Draft, disk, pool, volume } from '@labstead/sdk';
import type { NasLab } from './options.ts';
import { use } from './session.ts';
import type { Dataset, Disk, Pool, Vdev } from './shapes.ts';

type PoolItem = Draft<typeof pool>;
type DiskItem = Draft<typeof disk>;
type VolumeItem = Draft<typeof volume>;

const properties = ['used', 'available', 'quota', 'refquota', 'volsize', 'mountpoint', 'type'];
export const rootQuery = [[], { extra: { flat: true, retrieve_children: false, properties } }] as const;
const allQuery = [[], { extra: { flat: true, retrieve_children: true, properties } }] as const;
const internal = /^[^/]+\/(\.system|ix-applications|ix-apps|\.ix-virt)(\/|$)/;
const broken = ['FAULTED', 'OFFLINE', 'UNAVAIL', 'REMOVED', 'SUSPENDED'];

const leaves = (vdevs: Vdev[]): Vdev[] =>
  vdevs.flatMap((vdev) => (vdev.children.length > 0 ? leaves(vdev.children) : [vdev]));
const errorsOf = ({ stats }: Vdev) => stats.read_errors + stats.write_errors + stats.checksum_errors;
const isScanning = ({ scan }: Pool, what: 'SCRUB' | 'RESILVER') => scan?.function === what && scan.state === 'SCANNING';

export function poolState(one: Pool): PoolItem['state'] {
  if (isScanning(one, 'RESILVER')) return 'rebuilding';
  if (one.status === 'DEGRADED') return 'degraded';
  return one.status === 'ONLINE' ? 'healthy' : 'failed';
}

const layouts: Record<string, string> = { MIRROR: 'Mirror', DISK: 'Single disk', STRIPE: 'Single disk' };
export function layoutOf(vdevs: Vdev[]): string | undefined {
  const counts = new Map<string, number>();
  for (const { type } of vdevs) {
    const name = layouts[type] ?? type;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const parts = [...counts].map(([name, count]) => (count > 1 ? `${count} x ${name}` : name));
  return parts.length > 0 ? parts.join(', ') : undefined;
}

function poolItem(one: Pool, root: Dataset | undefined, ids: Map<string, string>): PoolItem {
  const members = leaves(Object.values(one.topology ?? {}).flat());
  const scrubbing = isScanning(one, 'SCRUB');
  const busy = scrubbing || isScanning(one, 'RESILVER');
  const used = Number(root?.used.parsed ?? one.allocated ?? 0);
  return {
    id: one.name,
    name: one.name,
    machine: 'system',
    state: poolState(one),
    used,
    size: root ? used + Number(root.available.parsed) : (one.size ?? 0),
    layout: layoutOf(one.topology?.data ?? []),
    disks: members.flatMap(({ disk: name }) => ids.get(name ?? '') ?? []),
    progress: busy ? (one.scan?.percentage ?? undefined) : undefined,
    checkedAt: one.scan?.function === 'SCRUB' ? one.scan.end_time?.$date : undefined,
    errors: members.reduce((sum, member) => sum + errorsOf(member), 0) + (one.scan?.errors ?? 0),
    problem: one.healthy && one.status === 'ONLINE' ? undefined : (one.status_detail ?? undefined),
    cannot: [scrubbing ? 'check' : 'stopCheck', ...(isScanning(one, 'RESILVER') ? ['check'] : [])],
  };
}

const diskTypes: Record<string, DiskItem['type']> = { SSD: 'ssd', HDD: 'hdd' };

function diskItem(one: Disk, heat: number | null | undefined, member: Vdev | undefined, pool?: string): DiskItem {
  const errors = member ? errorsOf(member) : 0;
  const state = broken.includes(member?.status ?? '')
    ? 'failed'
    : member?.status === 'DEGRADED' || errors > 0
      ? 'degraded'
      : 'healthy';
  return {
    id: one.identifier,
    name: one.name,
    machine: 'system',
    ...(member ? { state } : {}),
    problem: member && state !== 'healthy' ? (errors > 0 ? `${errors} errors` : member.status) : undefined,
    type: one.bus === 'USB' ? 'usb' : diskTypes[one.type ?? ''],
    size: one.size ?? undefined,
    model: one.model?.replaceAll('_', ' ') || undefined,
    path: `/dev/${one.name}`,
    serial: one.serial || undefined,
    temperature: heat ?? undefined,
    pool,
  };
}

const limitOf = ({ quota, refquota, volsize }: Dataset) =>
  [volsize, refquota, quota].map((property) => Number(property?.parsed ?? 0)).find((size) => size > 0);

function volumeItem(one: Dataset, pools: Map<string, Pool>, shared: Set<string>): VolumeItem {
  const used = Number(one.used.parsed);
  const owner = pools.get(one.pool);
  const state = owner ? poolState(owner) : 'healthy';
  return {
    id: one.id,
    name: one.name.split('/').slice(1).join('/'),
    machine: 'system',
    state,
    problem: one.locked
      ? 'Locked, enter its key in TrueNAS'
      : state === 'healthy'
        ? undefined
        : `Pool ${one.pool} has a problem`,
    used,
    size: limitOf(one) ?? used + Number(one.available.parsed),
    type: one.type === 'VOLUME' ? 'volume' : shared.has(one.mountpoint ?? '') ? 'share' : 'dataset',
    path: one.mountpoint ?? undefined,
    pool: one.pool,
  };
}

export const collectStorage = (lab: NasLab) =>
  use(lab, async (session) => {
    const [pools, datasets, disks, heat, smb, nfs] = await Promise.all([
      session.call<Pool[]>('pool.query'),
      session.call<Dataset[]>('pool.dataset.query', ...allQuery),
      session.call<Disk[]>('disk.query', [], { extra: { pools: true } }),
      session.call<Record<string, number | null>>('disk.temperatures').catch((): Record<string, number | null> => ({})),
      session.call<{ path: string }[]>('sharing.smb.query').catch(() => []),
      session.call<{ path: string }[]>('sharing.nfs.query').catch(() => []),
    ]);
    const ids = new Map(disks.map(({ name, identifier }) => [name, identifier]));
    const members = new Map(
      pools.flatMap((one) =>
        leaves(Object.values(one.topology ?? {}).flat()).map(
          (leaf) => [leaf.disk ?? '', { leaf, pool: one.name }] as const,
        ),
      ),
    );
    const byName = new Map(pools.map((one) => [one.name, one]));
    const shared = new Set([...smb, ...nfs].map(({ path }) => path));
    return {
      pool: pools.map((one) =>
        poolItem(
          one,
          datasets.find(({ id }) => id === one.name),
          ids,
        ),
      ),
      disk: disks.map((one) => diskItem(one, heat[one.name], members.get(one.name)?.leaf, members.get(one.name)?.pool)),
      volume: datasets
        .filter(({ id, pool: name }) => id !== name && !internal.test(id) && byName.has(name))
        .map((one) => volumeItem(one, byName, shared)),
    };
  });
