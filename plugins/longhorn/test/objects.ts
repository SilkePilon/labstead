export const GB = 2 ** 30;
const at = '2026-12-30T10:00:00Z';
const space = 'longhorn-system';

export interface VolumeOptions {
  state?: string;
  robustness?: string;
  claim?: string;
  wanted?: number;
  conditions?: object[];
}
export const volume = (
  name: string,
  { state = 'attached', robustness = 'healthy', claim, wanted = 3, conditions = [] }: VolumeOptions = {},
) => ({
  apiVersion: 'longhorn.io/v1beta2',
  kind: 'Volume',
  metadata: { name, namespace: space, uid: name, creationTimestamp: at },
  spec: { size: String(10 * GB), numberOfReplicas: wanted, accessMode: 'rwo', dataEngine: 'v1', frontend: 'blockdev' },
  status: {
    state,
    robustness,
    actualSize: 4 * GB,
    currentNodeID: state === 'attached' ? 'rack-1' : '',
    conditions: conditions.length > 0 ? conditions : [{ type: 'Scheduled', status: 'True', reason: '', message: '' }],
    kubernetesStatus: claim
      ? {
          pvName: name,
          pvStatus: 'Bound',
          namespace: claim.split('/')[0],
          pvcName: claim.split('/')[1],
          lastPVCRefAt: '',
          workloadsStatus: [],
        }
      : { pvName: '', pvcName: '', namespace: '', lastPVCRefAt: '' },
  },
});
export const replica = (volumeName: string, node: string, more: object = {}) => ({
  metadata: { name: `${volumeName}-r-${node}`, namespace: space, uid: `${volumeName}-${node}`, creationTimestamp: at },
  spec: { volumeName, nodeID: node, diskID: 'disk', failedAt: '', healthyAt: at, active: true, ...more },
  status: { currentState: 'running', storageIP: `10.42.0.${node.at(-1)}` },
});
export const engine = (volumeName: string, modes: Record<string, string>, more: object = {}) => ({
  metadata: { name: `${volumeName}-e-0`, namespace: space, uid: `${volumeName}-e`, creationTimestamp: at },
  spec: { volumeName, active: true },
  status: {
    replicaModeMap: Object.fromEntries(Object.entries(modes).map(([node, mode]) => [`${volumeName}-r-${node}`, mode])),
    rebuildStatus: {},
    isExpanding: false,
    ...more,
  },
});
export const node = (
  name: string,
  { free = 60, conditions = [], disk = [] }: { free?: number; conditions?: object[]; disk?: object[] } = {},
) => ({
  metadata: { name, namespace: space, uid: name, creationTimestamp: at },
  spec: {
    name,
    allowScheduling: true,
    disks: {
      'default-disk-1': {
        path: '/var/lib/longhorn/',
        allowScheduling: true,
        evictionRequested: false,
        storageReserved: 0,
        tags: [],
      },
    },
  },
  status: {
    conditions: [{ type: 'Ready', status: 'True' }, ...conditions],
    diskStatus: {
      'default-disk-1': {
        diskPath: '/var/lib/longhorn/',
        storageMaximum: 100 * GB,
        storageAvailable: free * GB,
        storageScheduled: 30 * GB,
        conditions: [
          { type: 'Ready', status: 'True' },
          ...(disk.length > 0 ? disk : [{ type: 'Schedulable', status: 'True' }]),
        ],
      },
    },
  },
});
const list = (items: object[]) => ({ metadata: { resourceVersion: '1' }, items });
const path = (plural: string) => `GET /apis/longhorn.io/v1beta2/${plural}`;
export const answers = (objects: { volumes: object[]; replicas?: object[]; engines?: object[]; nodes?: object[] }) => ({
  [path('volumes')]: list(objects.volumes),
  [path('replicas')]: list(objects.replicas ?? []),
  [path('engines')]: list(objects.engines ?? []),
  [path('nodes')]: list(objects.nodes ?? []),
});
