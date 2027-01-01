import { HostError } from '@labstead/sdk';
import { type AnyLab, find, listAll } from '../api/client.ts';
import type { Thing } from '../api/objects.ts';
import { type Resource, resources } from '../api/resources.ts';
import { slimPod } from '../live/slim.ts';
import type { Pod } from '../live/types.ts';
import type { Unit, UnitKind } from '../read/units.ts';
import { isStuck, problemOf } from '../read/words.ts';
import { EventLines, tellFirstLines } from './telling.ts';

export const workloads: Partial<Record<UnitKind, Resource>> = {
  Deployment: resources.deployments,
  StatefulSet: resources.statefulSets,
  DaemonSet: resources.daemonSets,
};

interface Progress {
  done: boolean;
  ready: number;
  wanted: number;
}

function progressOf(kind: UnitKind, { metadata, spec = {}, status = {} }: Thing): Progress {
  if (kind === 'DaemonSet') {
    const wanted = status.desiredNumberScheduled ?? 0;
    const ready = Math.min(status.updatedNumberScheduled ?? 0, status.numberAvailable ?? 0);
    return { done: status.observedGeneration >= metadata.generation! && ready >= wanted, ready, wanted };
  }
  const wanted = spec.replicas ?? 1;
  const updated = spec.updateStrategy?.type === 'OnDelete' ? (status.replicas ?? 0) : (status.updatedReplicas ?? 0);
  const ready = Math.min(updated, status.readyReplicas ?? 0);
  return {
    done:
      (status.observedGeneration ?? 0) >= metadata.generation! && ready >= wanted && (status.replicas ?? 0) <= wanted,
    ready,
    wanted,
  };
}

const selecting = (selector: Record<string, string>) =>
  Object.entries(selector)
    .map(([key, value]) => `${key}=${value}`)
    .join(',');

async function newPods(lab: AnyLab, { metadata, spec = {} }: Thing, since: number): Promise<Pod[]> {
  const pods = await listAll(lab, resources.pods, {
    space: metadata.namespace,
    labels: selecting(spec.selector?.matchLabels ?? {}),
  });
  return pods.map(slimPod).filter(({ created = 0, deleting }) => deleting === undefined && created >= since - 2000);
}

const BEAT = 1500;
const PATIENCE = 90_000;

export async function waitReady(
  lab: AnyLab,
  unit: Pick<Unit, 'kind' | 'space' | 'name'>,
  options: { limit?: number; since?: number } = {},
): Promise<void> {
  const resource = workloads[unit.kind];
  if (!resource) return;
  const { limit = 600_000, since = Date.now() } = options;
  let badSince: number | undefined;
  let said = '';
  const events = new EventLines(lab, unit.space, since);
  const tell = async (pods: Pod[]) => {
    const owners = pods.flatMap(({ owner }) => owner?.name ?? []);
    await events.tell(new Set([unit.name, ...owners, ...pods.map(({ name }) => name)]));
  };
  for (;;) {
    const thing = await find(lab, resource, unit.space, unit.name);
    if (!thing) throw new HostError('missing', `${unit.name} no longer exists`);
    const { done, ready, wanted } = progressOf(unit.kind, thing);
    const pods = await newPods(lab, thing, since);
    await tell(pods);
    if (done) {
      const [pod] = pods;
      const container = pod?.containers[0]?.name;
      if (pod && container) await tellFirstLines(lab, { space: unit.space!, name: pod.name }, container);
      return;
    }
    const text = wanted > 1 ? `${unit.name}: ${ready} of ${wanted} ready` : `${unit.name}: waiting until it is ready`;
    if (text !== said) lab.step((said = text));
    const now = Date.now();
    const stuck = pods.find((pod) => isStuck(pod) && problemOf(pod, now));
    badSince = stuck ? (badSince ?? now) : undefined;
    if (stuck && now - badSince! > PATIENCE)
      throw new HostError('service', `${unit.name} does not start. ${problemOf(stuck, now)}`);
    if (now - since > limit)
      throw new HostError('timeout', `${unit.name} is not ready after ${Math.round(limit / 60_000)} minutes`);
    await lab.sleep(BEAT);
  }
}

export async function waitStopped(
  lab: AnyLab,
  unit: Pick<Unit, 'kind' | 'space' | 'name'>,
  limit = 180_000,
): Promise<void> {
  const resource = workloads[unit.kind];
  const startedAt = Date.now();
  while (resource) {
    const thing = await find(lab, resource, unit.space, unit.name);
    const left = unit.kind === 'DaemonSet' ? thing?.status?.currentNumberScheduled : thing?.status?.replicas;
    if (!left) return;
    if (Date.now() - startedAt > limit) throw new HostError('timeout', `${unit.name} does not stop`);
    await lab.sleep(BEAT);
  }
}
