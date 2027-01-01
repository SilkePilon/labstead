import { type AnyLab, listAll } from '../../kubernetes/src/api/client.ts';
import { type Condition, type Raw, type Thing, timeOf } from '../../kubernetes/src/api/objects.ts';
import type { Resource } from '../../kubernetes/src/api/resources.ts';

const make = (plural: string, kind: string): Resource => ({
  group: 'longhorn.io',
  version: 'v1beta2',
  plural,
  kind,
  spaced: true,
});
export const longhorn = {
  volumes: make('volumes', 'Volume'),
  replicas: make('replicas', 'Replica'),
  engines: make('engines', 'Engine'),
  nodes: make('nodes', 'Node'),
};

export interface Copy {
  name: string;
  space: string;
  volume: string;
  node: string;
  mode: 'ok' | 'rebuilding' | 'failed' | 'stopped';
  failedAt?: number | undefined;
  progress?: number | undefined;
}
export interface LonghornVolume {
  name: string;
  space: string;
  state: string;
  robustness: string;
  size: number;
  actual: number;
  wanted: number;
  node: string;
  claim?: string | undefined;
  disk?: string | undefined;
  shared: boolean;
  created?: number | undefined;
  conditions: Condition[];
  copies: Copy[];
  expanding: boolean;
  expansionError?: string | undefined;
}
export interface LonghornDisk {
  id: string;
  node: string;
  path: string;
  size: number;
  free: number;
  scheduled: number;
  open: boolean;
  evicting: boolean;
  conditions: Condition[];
}
export interface LonghornNode {
  name: string;
  open: boolean;
  conditions: Condition[];
  disks: LonghornDisk[];
}
export interface Storage {
  volumes: LonghornVolume[];
  nodes: LonghornNode[];
}

const pick = (conditions: Condition[] | null | undefined): Condition[] =>
  (conditions ?? []).map(({ type, status, reason, message }) => ({
    type,
    status,
    ...(reason ? { reason } : {}),
    ...(message ? { message } : {}),
  }));

function copiesOf(replicas: Thing[], engine: Thing | undefined): Copy[] {
  const { replicaModeMap = {}, rebuildStatus = {} } = engine?.status ?? {};
  const rebuilds = Object.values((rebuildStatus ?? {}) as Record<string, Raw>).filter((one) => one?.isRebuilding);
  return replicas.map(({ metadata, spec = {}, status = {} }): Copy => {
    const mode = (replicaModeMap ?? {})[metadata.name];
    const address = status.storageIP ?? status.ip;
    const rebuild = Object.entries((rebuildStatus ?? {}) as Record<string, Raw>).find(
      ([url, one]) => one?.isRebuilding && address !== undefined && url.includes(address),
    )?.[1];
    const failed = Boolean(spec.failedAt) || mode === 'ERR' || status.currentState === 'error';
    return {
      name: metadata.name,
      space: metadata.namespace ?? '',
      volume: spec.volumeName ?? '',
      node: spec.nodeID ?? '',
      mode: failed
        ? 'failed'
        : mode === 'WO'
          ? 'rebuilding'
          : mode === 'RW'
            ? 'ok'
            : spec.healthyAt
              ? 'stopped'
              : 'rebuilding',
      failedAt: timeOf(spec.failedAt),
      progress: mode === 'WO' ? (rebuild ?? rebuilds[0])?.progress : undefined,
    };
  });
}

export async function readStorage(lab: AnyLab): Promise<Storage> {
  const [volumes, replicas, engines, nodes] = await Promise.all([
    listAll(lab, longhorn.volumes),
    listAll(lab, longhorn.replicas),
    listAll(lab, longhorn.engines),
    listAll(lab, longhorn.nodes),
  ]);
  const copies = Map.groupBy(replicas, ({ spec }) => spec?.volumeName as string);
  const engineOf = new Map(
    engines.filter(({ spec }) => spec?.active !== false).map((engine) => [engine.spec?.volumeName as string, engine]),
  );
  return {
    volumes: volumes.map(({ metadata, spec = {}, status = {} }) => {
      const engine = engineOf.get(metadata.name);
      const { pvcName, namespace, pvName, lastPVCRefAt } = status.kubernetesStatus ?? {};
      return {
        name: metadata.name,
        space: metadata.namespace ?? '',
        state: status.state ?? '',
        robustness: status.robustness ?? 'unknown',
        size: Number(spec.size ?? 0),
        actual: status.actualSize ?? 0,
        wanted: spec.numberOfReplicas ?? 0,
        node: status.currentNodeID ?? '',
        claim: pvcName && !lastPVCRefAt ? `${namespace}/${pvcName}` : undefined,
        disk: pvName || undefined,
        shared: spec.accessMode === 'rwx',
        created: timeOf(metadata.creationTimestamp),
        conditions: pick(status.conditions),
        copies: copiesOf(copies.get(metadata.name) ?? [], engine),
        expanding: engine?.status?.isExpanding === true || status.expansionRequired === true,
        expansionError: engine?.status?.lastExpansionError || undefined,
      };
    }),
    nodes: nodes.map(({ metadata, spec = {}, status = {} }) => ({
      name: metadata.name,
      open: spec.allowScheduling !== false,
      conditions: pick(status.conditions),
      disks: Object.entries((status.diskStatus ?? {}) as Record<string, Raw>).map(([id, disk]) => {
        const wanted = spec.disks?.[id] ?? {};
        return {
          id: `${metadata.name}/${id}`,
          node: metadata.name,
          path: disk.diskPath || wanted.path || '',
          size: disk.storageMaximum ?? 0,
          free: disk.storageAvailable ?? 0,
          scheduled: disk.storageScheduled ?? 0,
          open: wanted.allowScheduling !== false,
          evicting: wanted.evictionRequested === true,
          conditions: pick(disk.conditions),
        };
      }),
    })),
  };
}
