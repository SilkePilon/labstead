import type { Snapshot } from '../live/cluster.ts';
import { type Distro, distroName } from './distro.ts';
import { cronUnit, readUnits, type Unit } from './units.ts';
import { isHelper, parseImage } from './words.ts';

export interface GitOps {
  by: 'argocd' | 'flux';
  space?: string;
  name: string;
  type: 'Application' | 'Kustomization' | 'HelmRelease';
}
export interface Release {
  space: string;
  name: string;
}
export interface Group {
  id: string;
  space: string;
  base: string;
  name?: string;
  units: Unit[];
  crons: Unit[];
  system: boolean;
  bundled: boolean;
  gitops?: GitOps | undefined;
  release?: Release | undefined;
}

const INSTANCE = 'app.kubernetes.io/instance';
const PART_OF = 'app.kubernetes.io/part-of';
const NAME = 'app.kubernetes.io/name';

const systemSpace =
  /^(kube-(system|public|node-lease|flannel)|.*-system|.*-operators?|operators|cert-manager|argocd|argo-cd|external-secrets|external-dns|tailscale|calico-.*|tigera-.*|openshift-.*|cnpg-.*|local-path-storage|node-feature-discovery|reloader|kyverno|gatekeeper.*|ingress-nginx|traefik|system-upgrade)$/;
const bundledName =
  /^(coredns|rke2-.*|kube-(apiserver|controller-manager|scheduler|proxy|vip|flannel.*|router|dns)|cloud-controller-manager|etcd|metrics-server|local-path-provisioner|kindnet|svclb-.*|calico-.*|canal|konnectivity-agent|hostpath-provisioner|storage-provisioner|snapshot-controller.*|helm-install-.*|talos-.*|coredns-.*)$/;

export const isSystemSpace = (space: string): boolean => systemSpace.test(space);
const isBundled = ({ space, name }: Unit) =>
  (space === 'kube-system' || space === 'kube-flannel' || space === 'local-path-storage') && bundledName.test(name);

export function gitopsOf(unit: Unit): GitOps | undefined {
  const { marks, labels } = unit;
  const release = labels['helm.toolkit.fluxcd.io/name'];
  if (release)
    return {
      by: 'flux',
      type: 'HelmRelease',
      name: release,
      space: labels['helm.toolkit.fluxcd.io/namespace'] ?? unit.space,
    };
  const kustomization = labels['kustomize.toolkit.fluxcd.io/name'];
  if (kustomization)
    return {
      by: 'flux',
      type: 'Kustomization',
      name: kustomization,
      space: labels['kustomize.toolkit.fluxcd.io/namespace'] ?? 'flux-system',
    };
  const [tracked] = (marks['argocd.argoproj.io/tracking-id'] ?? '').split(':');
  if (tracked) {
    const [first = '', second] = tracked.split('_');
    return { by: 'argocd', type: 'Application', name: second ?? first, ...(second ? { space: first } : {}) };
  }
  const label = labels['argocd.argoproj.io/instance'];
  return label ? { by: 'argocd', type: 'Application', name: label } : undefined;
}

const releaseOf = ({ marks, space }: Unit): Release | undefined => {
  const name = marks['meta.helm.sh/release-name'];
  return name ? { name, space: marks['meta.helm.sh/release-namespace'] ?? space } : undefined;
};

const extends_ = (name: string, base: string) => name === base || name.startsWith(`${base}-`);

export class Groups {
  readonly all = new Map<string, Group>();

  add(space: string, base: string, unit: Unit, more: Partial<Group> = {}): Group {
    const id = `${space}/${base}`;
    const group = this.all.get(id) ?? {
      id,
      space,
      base,
      units: [],
      crons: [],
      system: isSystemSpace(space),
      bundled: false,
    };
    this.all.set(id, group);
    (unit.kind === 'CronJob' ? group.crons : group.units).push(unit);
    Object.assign(group, {
      ...more,
      ...(group.release ? { release: group.release } : {}),
      ...(group.gitops ? { gitops: group.gitops } : {}),
    });
    return group;
  }

  join(from: Group, into: Group): void {
    into.units.push(...from.units);
    into.crons.push(...from.crons);
    into.gitops ??= from.gitops;
    into.release ??= from.release;
    this.all.delete(from.id);
  }
}

const explicitName = ({ labels, podLabels }: Unit) =>
  labels[INSTANCE] ?? podLabels[INSTANCE] ?? labels[PART_OF] ?? podLabels[PART_OF];

function keyOf(unit: Unit, gitopsNames: ReadonlyMap<string, string>): string {
  const release = releaseOf(unit);
  if (release) return release.name;
  const gitops = gitopsOf(unit);
  const shared = gitops && gitopsNames.get(`${gitops.by}/${gitops.name}/${unit.space}`);
  if (shared) return shared;
  const explicit = explicitName(unit);
  if (explicit && !(gitops && gitops.name === explicit)) return explicit;
  const label =
    unit.labels[NAME] ?? unit.podLabels[NAME] ?? unit.labels.app ?? unit.podLabels.app ?? unit.labels['k8s-app'];
  return label && extends_(unit.name, label) ? label : unit.name;
}

function sharedGitops(units: Unit[], routed: ReadonlySet<string>): Map<string, string> {
  const sets = new Map<string, { gitops: GitOps; units: Unit[] }>();
  for (const unit of units) {
    const gitops = gitopsOf(unit);
    if (!gitops) continue;
    const key = `${gitops.by}/${gitops.name}/${unit.space}`;
    const entry = sets.get(key) ?? { gitops, units: [] };
    entry.units.push(unit);
    sets.set(key, entry);
  }
  const names = new Map<string, string>();
  for (const [key, { gitops, units: members }] of sets) {
    const open = members.filter((unit) => routed.has(unit.key));
    const close = members.some(({ name }) => extends_(name, gitops.name) || extends_(gitops.name, name));
    if (open.length <= 1 && (close || gitops.by === 'argocd')) names.set(key, gitops.name);
  }
  return names;
}

const matches = (selector: Record<string, string>, labels: Record<string, string>) => {
  const wanted = Object.entries(selector);
  return wanted.length > 0 && wanted.every(([key, value]) => labels[key] === value);
};

export function unitsBehind(snapshot: Snapshot, units: Unit[]): Map<string, Unit[]> {
  const spaces = Map.groupBy(units, ({ space }) => space);
  return new Map(
    snapshot.services.map((service) => [
      `${service.space}/${service.name}`,
      (spaces.get(service.space) ?? []).filter((unit) =>
        matches(service.selector, unit.pods[0]?.labels ?? unit.podLabels),
      ),
    ]),
  );
}

function joinHelpers(groups: Groups, routed: ReadonlySet<string>, services: ReadonlyMap<string, Unit[]>): void {
  const isOpen = (group: Group) => group.units.some((unit) => routed.has(unit.key));
  const onlyHelpers = (group: Group) =>
    group.units.length > 0 && group.units.every((unit) => isHelper(unit.images[0]?.image ?? '', unit.name));
  const neighbours = (group: Group) =>
    [...groups.all.values()].filter(
      (other) => other !== group && other.space === group.space && !other.bundled && other.units.length > 0,
    );

  for (const group of [...groups.all.values()].sort((a, b) => b.base.length - a.base.length)) {
    if (group.bundled) continue;
    const near = neighbours(group);
    const parent = near
      .filter((other) => group.base.startsWith(`${other.base}-`))
      .sort((a, b) => a.base.length - b.base.length)[0];
    const separate = group.release && parent?.release && group.release.name !== parent.release.name;
    if (parent && !separate && !(isOpen(group) && isOpen(parent))) {
      groups.join(group, parent);
      continue;
    }
    if (!onlyHelpers(group) || group.release) continue;
    const users = near.filter((other) => !onlyHelpers(other));
    const names = new Set(
      [...services]
        .filter(([, units]) => units.some((unit) => group.units.includes(unit)))
        .map(([id]) => id.slice(id.indexOf('/') + 1)),
    );
    const asking = users.filter((other) =>
      other.units.some(({ mentions }) => mentions.some((name) => names.has(name))),
    );
    if (asking.length === 1) groups.join(group, asking[0]!);
    else if (asking.length === 0 && users.length === 1 && !group.system) groups.join(group, users[0]!);
  }

  const families = Map.groupBy(
    [...groups.all.values()].filter(
      (group) => !group.bundled && !group.release && group.units.length > 0 && group.base.includes('-'),
    ),
    ({ space, base }) => `${space}/${base.slice(0, base.indexOf('-'))}`,
  );
  for (const [id, members] of families) {
    const base = id.slice(id.indexOf('/') + 1);
    const [first, ...rest] = members as [Group, ...Group[]];
    const named =
      first.space === base ||
      members.some((group) => onlyHelpers(group)) ||
      members.some(({ units }) => units.some(({ mentions }) => mentions.some((name) => extends_(name, base))));
    if (rest.length === 0 || !named || members.filter(isOpen).length > 1 || groups.all.has(id)) continue;
    groups.all.delete(first.id);
    const family: Group = { ...first, id, base };
    groups.all.set(id, family);
    for (const group of rest) groups.join(group, family);
  }
}

const MANAGED = 'tailscale.com/managed';
const isProxy = ({ labels, podLabels }: Unit) => labels[MANAGED] === 'true' || podLabels[MANAGED] === 'true';
const isOperator = ({ images }: Unit) => images.some(({ image }) => /tailscale\/(k8s-)?operator/.test(image));
export function joinProxies(groups: Groups): void {
  const all = [...groups.all.values()];
  const proxies = all.filter(({ units }) => units.length > 0 && units.every(isProxy));
  const into = all.find(({ units }) => units.some(isOperator)) ?? proxies.shift();
  if (!into || proxies.length === 0) return;
  if (!into.units.some(isOperator)) into.name = 'Tailscale';
  for (const group of proxies) groups.join(group, into);
}

const managerOf = ({ labels, podLabels }: Unit) =>
  Object.entries({ ...podLabels, ...labels }).find(
    ([key]) => key.endsWith('/managed-by') && key !== 'app.kubernetes.io/managed-by',
  )?.[1];
export function joinManaged(groups: Groups): void {
  for (const group of [...groups.all.values()]) {
    const [manager, ...others] = new Set(group.units.map(managerOf));
    if (!manager || others.length) continue;
    const into = [...groups.all.values()].find(
      (other) => other !== group && other.space === group.space && other.units.some(({ name }) => name === manager),
    );
    if (into) groups.join(group, into);
  }
}

export interface Grouped {
  groups: Group[];
  units: Unit[];
  behind: Map<string, Unit[]>;
  byUnit: Map<string, Group>;
}

export function groupUnits(snapshot: Snapshot, distro: Distro): Grouped {
  const units = readUnits(snapshot);
  const behind = unitsBehind(snapshot, units);
  const routed = new Set<string>();
  for (const route of [...snapshot.ingresses, ...snapshot.httpRoutes, ...snapshot.ingressRoutes])
    for (const { service, serviceSpace } of route.rules)
      for (const unit of behind.get(`${serviceSpace ?? route.space}/${service}`) ?? []) routed.add(unit.key);

  const groups = new Groups();
  const crons = snapshot.cronJobs.map(cronUnit);
  const names = sharedGitops([...units, ...crons], routed);
  for (const unit of [...units, ...crons]) {
    if (isBundled(unit))
      groups.add('kube-system', 'cluster', unit, { name: distroName(distro), bundled: true, system: true });
    else {
      const release = releaseOf(unit);
      groups.add(unit.space, keyOf(unit, names), unit, { gitops: gitopsOf(unit), ...(release ? { release } : {}) });
    }
  }
  joinProxies(groups);
  joinManaged(groups);
  joinHelpers(groups, routed, behind);
  const all = [...groups.all.values()];
  const byUnit = new Map<string, Group>();
  for (const group of all) for (const unit of [...group.units, ...group.crons]) byUnit.set(unit.key, group);
  return { groups: all, units, behind, byUnit };
}

export function mainUnit(group: Group, behind: ReadonlyMap<string, Unit[]>): Unit | undefined {
  const served = new Set([...behind.values()].flat());
  const rank = (unit: Unit) => {
    const image = unit.images[0]?.image ?? '';
    let score = 0;
    if (!isHelper(image, unit.name)) score += 100;
    if (unit.name === group.base || parseImage(image).base === group.base) score += 40;
    if (/(^|-)(server|web|app|frontend|ui|core|main)$/.test(unit.name)) score += 20;
    if (served.has(unit)) score += 10;
    if (unit.kind === 'DaemonSet' || unit.kind === 'Pod') score -= 5;
    return score;
  };
  return [...group.units].sort((a, b) => rank(b) - rank(a) || (a.created ?? 0) - (b.created ?? 0))[0];
}
