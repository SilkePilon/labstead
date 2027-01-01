import { workloads } from '../act/rollout.ts';
import { type AnyLab, find, listAll, read } from '../api/client.ts';
import type { Thing } from '../api/objects.ts';
import { resources } from '../api/resources.ts';
import { type Origin, originOf } from '../gitops/source.ts';
import { Sources, variablesOf } from '../inspect.ts';
import { theCluster } from '../live/cluster.ts';
import { type Group, gitopsOf } from '../read/groups.ts';
import type { Unit } from '../read/units.ts';
import { groupFor, podFor, type Target } from '../target.ts';
import type { Place } from './fields.ts';
import { containersOf } from './manifest.ts';

export interface Context {
  group: Group;
  unit: Unit;
  thing: Thing | undefined;
  container: string;
  given: Map<string, string>;
  places: Place[];
  origin: Origin | undefined;
}

const pickContainer = (unit: Unit, thing: Thing | undefined): string => {
  const all = containersOf(thing ?? ({} as Thing));
  return (all.find(({ name }) => name === unit.name) ?? all[0])?.name ?? '';
};

export async function contextFor(lab: AnyLab, item: Target): Promise<Context> {
  let unit: Unit | undefined;
  let group: Group | undefined;
  let container: string | undefined;
  if (item.kind === 'part') {
    const found = await podFor(lab, item);
    ({ unit, group, container } = found);
  } else {
    const found = await groupFor(lab, item);
    unit = found.main;
    group = found.group;
  }
  if (!unit || !group) throw new Error(`${item.name} has nothing that can be changed`);
  const resource = workloads[unit.kind];
  const thing = resource ? await read(lab, resource, unit.space, unit.name) : undefined;
  const chosen = container ?? pickContainer(unit, thing);
  const spec = containersOf(thing ?? ({} as Thing)).find(({ name }) => name === chosen);
  const gitops = gitopsOf(unit) ?? group.gitops;
  const [given, origin] = await Promise.all([
    variablesOf(new Sources(lab, unit.space), spec),
    gitops ? originOf(lab, gitops) : undefined,
  ]);
  return {
    group,
    unit,
    thing: thing && { ...thing, kind: unit.kind, apiVersion: 'apps/v1' },
    container: chosen,
    given: new Map(Object.entries(given)),
    places: theCluster().reflectors.nodes.all.map(({ name, arch, labels }) => ({ name, arch, labels })),
    origin,
  };
}

export async function autoscaled(lab: AnyLab, unit: Unit): Promise<boolean> {
  const scalers = {
    group: 'autoscaling',
    version: 'v2',
    plural: 'horizontalpodautoscalers',
    kind: 'HorizontalPodAutoscaler',
    spaced: true,
  };
  const list = await listAll(lab, scalers, { space: unit.space }).catch(() => []);
  return list.some(({ spec }) => spec?.scaleTargetRef?.kind === unit.kind && spec.scaleTargetRef.name === unit.name);
}

export const claimOf = (lab: AnyLab, space: string, name: string) => find(lab, resources.claims, space, name);
