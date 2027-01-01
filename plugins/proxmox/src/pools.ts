import type { Draft, pool } from '@labstead/sdk';
import { readIfAllowed } from './api.ts';
import { ready } from './basics.ts';
import { disksOfNode } from './disks.ts';
import { inGroups } from './groups.ts';
import { memory, onlineNodes } from './memory.ts';
import type { ProxmoxLab } from './options.ts';
import { nodeId } from './places.ts';

type Pool = Draft<typeof pool>;
interface ZfsEntry {
  name: string;
  size: number;
  alloc: number;
  health: string;
}
interface Vdev {
  name: string;
  state?: string;
  read?: number;
  write?: number;
  cksum?: number;
  children?: Vdev[];
}
interface ZfsDetail extends Vdev {
  scan?: string;
  status?: string;
  errors?: string;
}
interface ThinEntry {
  lv: string;
  vg: string;
  metadata_size: number;
  metadata_used: number;
}
interface CephStatus {
  health: { status: string; checks?: Record<string, { summary: { message: string } }> };
  pgmap?: { bytes_used: number; bytes_total: number; degraded_ratio?: number };
}

const states: Record<string, Pool['state']> = { ONLINE: 'healthy', DEGRADED: 'degraded' };
const layouts: [RegExp, string][] = [
  [/^draid(\d)/, 'dRAID$1'],
  [/^raidz(\d)/, 'RAIDZ$1'],
  [/^mirror/, 'Mirror'],
];
const extras = /^(logs|cache|spares|special|dedup)$/;

const leaves = (vdev: Vdev): Vdev[] => (vdev.children?.length ? vdev.children.flatMap(leaves) : [vdev]);

export function layoutOf(groups: Vdev[]): string {
  const data = groups.filter(({ name }) => !extras.test(name));
  const [pattern, label] = layouts.find(([test]) => test.test(data[0]?.name ?? '')) ?? [];
  if (!pattern || !label) return data.length > 1 ? 'Stripe' : 'Single disk';
  const name = data[0]!.name.replace(/-.*$/, '').replace(pattern, label);
  return data.length > 1 ? `${data.length} × ${name}` : name;
}

export function scanOf(scan = '', offset = 0): Pick<Pool, 'progress' | 'checkedAt'> & { resilver: boolean } {
  const resilver = /^resilver in progress/.test(scan);
  const progress = /([\d.]+)% done/.exec(scan)?.[1];
  const [, month, day, clock, year] = /^scrub repaired .* on \w+ (\w+) +(\d+) ([\d:]+) (\d{4})/.exec(scan) ?? [];
  const at = year ? Date.parse(`${day} ${month} ${year} ${clock} GMT`) - offset : Number.NaN;
  return {
    resilver,
    ...(progress === undefined ? {} : { progress: Number(progress) }),
    ...(Number.isNaN(at) ? {} : { checkedAt: at }),
  };
}

function zfsPool(
  node: string,
  entry: ZfsEntry,
  detail: ZfsDetail | undefined,
  offset: number,
  diskOf: (path: string) => string | undefined,
): Pool {
  const root = detail?.children?.find(({ name }) => name === entry.name);
  const groups = root?.children ?? [];
  const all = groups.flatMap(leaves);
  const errors = all.reduce((sum, one) => sum + (one.read ?? 0) + (one.write ?? 0) + (one.cksum ?? 0), 0);
  const { resilver, ...scan } = scanOf(detail?.scan, offset);
  const state = states[entry.health] ?? 'failed';
  const away = all.filter(({ state: own }) => own && !/^(ONLINE|AVAIL)$/.test(own)).length;
  const problem = [
    ...(away > 0 ? [`${away} of ${all.length} disks ${away === 1 ? 'is' : 'are'} missing or broken`] : []),
    ...(errors > 0 ? [`${errors} read, write or checksum errors`] : []),
  ].join(', ');
  const disks = [...new Set(all.map(({ name }) => diskOf(name)).filter((id) => id !== undefined))];
  return {
    id: `zfs/${node}/${entry.name}`,
    name: memory.resources.filter(({ type }) => type === 'node').length > 1 ? `${entry.name} on ${node}` : entry.name,
    machine: nodeId(node),
    state: resilver ? 'rebuilding' : state === 'healthy' && errors > 0 ? 'degraded' : state,
    used: entry.alloc,
    size: entry.size,
    ...(groups.length > 0 ? { layout: layoutOf(groups) } : {}),
    ...(disks.length > 0 ? { disks } : {}),
    ...scan,
    errors,
    ...(problem ? { problem } : {}),
  };
}

async function poolsOfNode(lab: ProxmoxLab, node: string, diskOf: (path: string) => string | undefined) {
  const base = `/nodes/${node}`;
  const [pools, thin] = await Promise.all([
    readIfAllowed<ZfsEntry[]>(lab, `${base}/disks/zfs`),
    readIfAllowed<ThinEntry[]>(lab, `${base}/disks/lvmthin`),
  ]);
  for (const { vg, lv, metadata_size, metadata_used } of thin ?? [])
    memory.thin.set(`${node}/${vg}/${lv}`, { metadata: metadata_size ? (metadata_used / metadata_size) * 100 : 0 });
  if (!pools?.length) return [];
  const clock = await readIfAllowed<{ time: number; localtime: number }>(lab, `${base}/time`);
  const offset = clock ? (clock.localtime - clock.time) * 1000 : 0;
  return inGroups(pools, 2, async (entry) => {
    const detail = await readIfAllowed<ZfsDetail>(lab, `${base}/disks/zfs/${entry.name}`);
    return zfsPool(node, entry, detail, offset, diskOf);
  });
}

const cephStates: Record<string, Pool['state']> = {
  HEALTH_OK: 'healthy',
  HEALTH_WARN: 'degraded',
  HEALTH_ERR: 'failed',
};
async function cephPool(lab: ProxmoxLab): Promise<Pool[]> {
  const usesCeph = [...memory.storages.values()].some(({ type }) => type === 'rbd' || type === 'cephfs');
  const status = usesCeph ? await readIfAllowed<CephStatus>(lab, '/cluster/ceph/status') : undefined;
  if (!status?.pgmap) return [];
  const { health, pgmap } = status;
  const problem = Object.values(health.checks ?? {})
    .map(({ summary }) => summary.message)
    .join(', ');
  return [
    {
      id: 'ceph',
      name: 'Ceph',
      logo: 'ceph',
      state: pgmap.degraded_ratio ? 'rebuilding' : (cephStates[health.status] ?? 'failed'),
      used: pgmap.bytes_used,
      size: pgmap.bytes_total,
      layout: 'Ceph',
      ...(pgmap.degraded_ratio ? { progress: 100 - pgmap.degraded_ratio * 100 } : {}),
      ...(problem ? { problem } : {}),
    },
  ];
}

export async function collectDisks(lab: ProxmoxLab) {
  await ready(lab);
  const [nodes, ceph] = await Promise.all([
    inGroups(onlineNodes(), 3, async (node) => {
      const { disks, idOf } = await disksOfNode(lab, node);
      const pools = await poolsOfNode(lab, node, idOf);
      const poolOf = (id: string) => pools.find((one) => one.disks?.includes(id))?.id;
      return { disks: disks.map((one) => ({ ...one, pool: poolOf(one.id) })), pools };
    }),
    cephPool(lab),
  ]);
  return { disk: nodes.flatMap(({ disks }) => disks), pool: [...nodes.flatMap(({ pools }) => pools), ...ceph] };
}
