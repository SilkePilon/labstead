import { HostError, type Source } from '@labstead/sdk';
import type { AnyLab } from './api/client.ts';
import { theView } from './collect.ts';
import type { Pod } from './live/types.ts';
import { mainContainer } from './read/apps.ts';
import { type Group, type Grouped, mainUnit } from './read/groups.ts';
import type { Unit } from './read/units.ts';

export interface Target {
  id: string;
  name: string;
  kind?: string;
  from?: Source[];
}

export const localId = (lab: AnyLab, item: Target): string => {
  const own =
    item.from?.find(({ connection }) => connection === lab.connection.id) ??
    item.from?.find(({ plugin }) => plugin === 'kubernetes');
  return own?.id ?? item.id;
};

export async function groupedNow(lab: AnyLab): Promise<Grouped> {
  const view = theView();
  await view.cluster.ready(lab);
  return view.group();
}

const gone = (name: string) => new HostError('missing', `${name} no longer exists in the cluster`);

export async function groupFor(
  lab: AnyLab,
  item: Target,
): Promise<{ group: Group; grouped: Grouped; main: Unit | undefined }> {
  const grouped = await groupedNow(lab);
  const id = localId(lab, item);
  const group = grouped.groups.find((one) => one.id === id);
  if (!group) throw gone(item.name);
  return { group, grouped, main: mainUnit(group, grouped.behind) };
}

export interface PodTarget {
  unit: Unit;
  pod: Pod;
  container: string;
  group: Group | undefined;
}
export async function podFor(lab: AnyLab, item: Target): Promise<PodTarget> {
  const grouped = await groupedNow(lab);
  const [space, name, container] = localId(lab, item).split('/');
  for (const unit of grouped.units) {
    const pod = unit.pods.find((one) => one.space === space && one.name === name);
    if (pod)
      return {
        unit,
        pod,
        container: container ?? mainContainer(unit, pod)?.name ?? '',
        group: grouped.byUnit.get(unit.key),
      };
  }
  throw gone(item.name);
}

const isRunning = (pod: Pod) => pod.phase === 'Running' && pod.deleting === undefined;
export async function runningPodFor(lab: AnyLab, item: Target): Promise<PodTarget> {
  if (item.kind !== 'app') {
    const found = await podFor(lab, item);
    if (!isRunning(found.pod)) throw new HostError('service', `${item.name} does not run`);
    return found;
  }
  const { group, main } = await groupFor(lab, item);
  for (const unit of [main, ...group.units]) {
    const pods = unit?.pods.filter(isRunning) ?? [];
    const pod = pods.find(({ ready }) => ready) ?? pods[0];
    if (unit && pod) return { unit, pod, container: mainContainer(unit, pod)?.name ?? '', group };
  }
  throw new HostError('service', `${item.name} does not run`);
}
