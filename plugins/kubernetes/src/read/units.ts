import type { Texts } from '../api/objects.ts';
import type { Snapshot } from '../live/cluster.ts';
import type { CronJob, Pod } from '../live/types.ts';

export type UnitKind =
  'Deployment' | 'StatefulSet' | 'DaemonSet' | 'Cluster' | 'VirtualMachine' | 'CronJob' | 'Job' | 'Pod' | 'Other';
export interface Unit {
  key: string;
  kind: UnitKind;
  owner?: { apiVersion: string; kind: string; name: string };
  space: string;
  name: string;
  labels: Texts;
  podLabels: Texts;
  marks: Texts;
  images: { name: string; image: string }[];
  wanted: number;
  ready: number;
  created?: number | undefined;
  stalled?: string | undefined;
  settled: boolean;
  claims: string[];
  mentions: string[];
  pods: Pod[];
  stopped?: boolean;
}

const imagesOf = (pods: Pod[]) => (pods[0]?.containers ?? []).map(({ name, image }) => ({ name, image }));
const tools = new Set(['node', 'helm', 'upgrade', 'beside']);
export const isOwnTool = ({ labels }: Pod) =>
  labels['app.kubernetes.io/name'] === 'labstead' && tools.has(labels['app.kubernetes.io/component'] ?? '');
const isDone = ({ phase }: Pod) => phase === 'Succeeded' || phase === 'Failed';

export const jobOwner = (job: { owner?: { kind: string; name: string } | undefined }) =>
  job.owner?.kind === 'CronJob' ? job.owner.name : undefined;

function fromPods(pods: Pod[], kind: UnitKind, name: string, owner?: Unit['owner']): Unit {
  const [first] = pods as [Pod, ...Pod[]];
  const alive = pods.filter((pod) => !isDone(pod));
  return {
    key: `${kind === 'Other' ? owner!.kind : kind}/${first.space}/${name}`,
    kind,
    ...(owner ? { owner } : {}),
    space: first.space,
    name,
    labels: first.labels,
    podLabels: first.labels,
    marks: first.marks,
    images: imagesOf(pods),
    wanted: Math.max(alive.length, 1),
    ready: alive.filter(({ ready }) => ready).length,
    created: first.created,
    settled: true,
    claims: [...new Set(pods.flatMap(({ claims }) => claims))],
    mentions: [],
    pods,
  };
}

export const cronUnit = (job: CronJob): Unit => ({
  key: `CronJob/${job.space}/${job.name}`,
  kind: 'CronJob',
  space: job.space,
  name: job.name,
  labels: job.labels,
  podLabels: job.podLabels,
  marks: job.marks,
  images: [],
  wanted: 0,
  ready: 0,
  created: job.created,
  settled: true,
  claims: [],
  mentions: [],
  pods: [],
});

export function readUnits(snapshot: Snapshot): Unit[] {
  const byOwner = new Map<string, Pod[]>();
  const put = (key: string, pod: Pod) => {
    const list = byOwner.get(key);
    if (list) list.push(pod);
    else byOwner.set(key, [pod]);
  };
  const loose: Pod[] = [];
  for (const pod of snapshot.pods.filter((one) => !isOwnTool(one))) {
    const { owner, space, name } = pod;
    if (!owner) loose.push(pod);
    else if (owner.kind === 'Node')
      put(
        `Node/${space}/${pod.node && name.endsWith(`-${pod.node}`) ? name.slice(0, -pod.node.length - 1) : name}`,
        pod,
      );
    else if (owner.kind === 'ReplicaSet') put(`Deployment/${space}/${owner.name.replace(/-[a-z0-9]+$/, '')}`, pod);
    else put(`${owner.kind}/${space}/${owner.name}`, pod);
  }
  const take = (key: string) => {
    const pods = byOwner.get(key) ?? [];
    byOwner.delete(key);
    return pods;
  };

  const units: Unit[] = [];
  for (const workload of [...snapshot.deployments, ...snapshot.statefulSets, ...snapshot.daemonSets]) {
    const key = `${workload.kind}/${workload.space}/${workload.name}`;
    units.push({
      key,
      kind: workload.kind,
      space: workload.space,
      name: workload.name,
      labels: workload.labels,
      podLabels: workload.podLabels,
      marks: workload.marks,
      images: workload.containers,
      wanted: workload.wanted,
      ready: workload.ready,
      created: workload.created,
      stalled: workload.stalled,
      settled: workload.current && workload.updated >= workload.wanted,
      claims: workload.claims,
      mentions: workload.mentions,
      pods: take(key),
      ...(workload.stopped || (workload.wanted === 0 && workload.kind !== 'DaemonSet') ? { stopped: true } : {}),
    });
  }
  for (const database of snapshot.postgres) {
    const pods = take(`Cluster/${database.space}/${database.name}`);
    units.push({
      key: `Cluster/${database.space}/${database.name}`,
      kind: 'Cluster',
      space: database.space,
      name: database.name,
      labels: database.labels,
      podLabels: pods[0]?.labels ?? {},
      marks: database.marks,
      images: database.image ? [{ name: 'postgres', image: database.image }] : imagesOf(pods),
      wanted: database.hibernated ? 0 : database.wanted,
      ready: database.ready,
      created: database.created,
      settled: true,
      claims: [...new Set(pods.flatMap(({ claims }) => claims))],
      mentions: [],
      pods,
      ...(database.hibernated ? { stopped: true } : {}),
    });
  }
  for (const virtual of snapshot.machines) {
    const pods = take(`VirtualMachineInstance/${virtual.space}/${virtual.name}`);
    units.push({
      key: `VirtualMachine/${virtual.space}/${virtual.name}`,
      kind: 'VirtualMachine',
      space: virtual.space,
      name: virtual.name,
      labels: virtual.labels,
      podLabels: pods[0]?.labels ?? {},
      marks: virtual.marks,
      images: [],
      wanted: virtual.running ? 1 : 0,
      ready: virtual.status === 'Running' ? 1 : 0,
      created: virtual.created,
      settled: virtual.status !== 'Starting' && virtual.status !== 'Provisioning',
      claims: [...new Set(pods.flatMap(({ claims }) => claims))],
      mentions: [],
      pods,
      ...(virtual.running ? {} : { stopped: true }),
    });
  }
  for (const job of snapshot.jobs) take(`Job/${job.space}/${job.name}`);
  for (const [key, pods] of byOwner) {
    const [kind = '', , name = ''] = key.split('/');
    if (kind === 'Job' || kind === 'CatalogSource') continue;
    if (kind === 'Node') units.push(fromPods(pods, 'Pod', name));
    else if (!pods.every(isDone))
      units.push(fromPods(pods, 'Other', name, { apiVersion: pods[0]!.owner!.apiVersion ?? '', kind, name }));
  }
  for (const pod of loose) if (!isDone(pod)) units.push(fromPods([pod], 'Pod', pod.name));
  return units;
}
