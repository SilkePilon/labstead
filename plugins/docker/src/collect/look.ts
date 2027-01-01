import { type Group, groupUnits } from '../apps/group.ts';
import { nameGroups } from '../apps/names.ts';
import { findHelper } from '../apps/services.ts';
import { makeUnit, type Unit } from '../apps/unit.ts';
import type { AnyLab, Summary } from '../engine/types.ts';
import { engineVersion, isPodman } from '../engine/version.ts';
import { helperLabel } from '../product.ts';
import { inspectAll, inspectedAt, markOf } from './inspect.ts';

export interface Named extends Group {
  name: string;
}
export interface View {
  list: Summary[];
  helpers: Summary[];
  units: Unit[];
  groups: Named[];
}

interface Pod {
  Name: string;
  InfraId?: string;
  Containers?: { Id: string }[];
}

async function readPods(lab: AnyLab): Promise<{ members: Map<string, string>; infra: Set<string> }> {
  const pods = await lab.get<Pod[]>('/v4.0.0/libpod/pods/json').catch(() => []);
  return {
    members: new Map(pods.flatMap(({ Name, Containers }) => (Containers ?? []).map(({ Id }) => [Id, Name] as const))),
    infra: new Set(pods.flatMap(({ InfraId }) => (InfraId ? [InfraId] : []))),
  };
}

function withPodPorts(shown: Summary[], all: Summary[], members: Map<string, string>): Summary[] {
  const open = new Map(
    all.flatMap(({ Id, Ports }) => (members.has(Id) && Ports?.length ? [[members.get(Id)!, Ports] as const] : [])),
  );
  const first = new Map<string, string>();
  for (const { Id, Image } of shown) {
    const pod = members.get(Id);
    if (pod && !first.has(pod) && !isStorage(Image)) first.set(pod, Id);
  }
  return shown.map((seen) => {
    const pod = members.get(seen.Id);
    return pod && first.get(pod) === seen.Id
      ? { ...seen, Ports: open.get(pod) ?? seen.Ports }
      : pod
        ? { ...seen, Ports: [] }
        : seen;
  });
}
const isStorage = (image: string) => /^(database|cache|queue|search)$/.test(findHelper(image)?.role ?? '');

const isOurs = ({ Labels }: Summary) => helperLabel in (Labels ?? {});

let last: { key: string; view: View } | undefined;

export async function look(lab: AnyLab): Promise<View> {
  const [all, version] = await Promise.all([
    lab.get<Summary[]>('/containers/json', { query: { all: true } }),
    engineVersion(lab),
  ]);
  const { members, infra } = isPodman(version)
    ? await readPods(lab)
    : { members: new Map<string, string>(), infra: new Set<string>() };
  const shown = all.filter((seen) => !isOurs(seen) && !infra.has(seen.Id) && seen.State !== 'removing');
  const list = infra.size === 0 ? shown : withPodPorts(shown, all, members);
  const details = await inspectAll(lab, list);
  const helpers = all.filter(isOurs);
  const key = [inspectedAt(), ...members.values(), ...list.map((seen) => `${seen.Id}${markOf(seen)}`)].join('\n');
  if (last?.key === key) return { ...last.view, helpers };
  const units = list.map((seen) => makeUnit(seen, details.get(seen.Id), members));
  const groups = groupUnits(units);
  const names = nameGroups(groups);
  const view = { list, helpers, units, groups: groups.map((group) => ({ ...group, name: names.get(group)! })) };
  last = { key, view };
  return view;
}
