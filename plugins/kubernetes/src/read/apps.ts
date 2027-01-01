import type { app, Draft, part } from '@labstead/sdk';
import { categoryOf, findService, logoOf, properName, serviceNamed } from '../../../_apps/services.ts';
import type { Snapshot } from '../live/cluster.ts';
import type { Container, Pod } from '../live/types.ts';
import type { PodUsage } from '../live/usage.ts';
import { type Group, type Grouped, mainUnit } from './groups.ts';
import { PLATFORM } from './machines.ts';
import type { Unit } from './units.ts';
import { isStuck, parseImage, problemOf, titleOf, versionOf } from './words.ts';

export type AppDraft = Draft<typeof app>;
export type PartDraft = Draft<typeof part>;
type State = AppDraft['state'];

const STARTING = 10 * 60_000;
type Marks = Record<string, string>;

function routeMarks(snapshot: Snapshot, grouped: Grouped): Map<Group, Marks[]> {
  const found = new Map<Group, Marks[]>();
  for (const route of [...snapshot.ingresses, ...snapshot.ingressRoutes, ...snapshot.httpRoutes]) {
    if (!Object.keys(route.marks).some((key) => key.startsWith('gethomepage.dev/'))) continue;
    for (const { service, serviceSpace } of route.rules)
      for (const unit of grouped.behind.get(`${serviceSpace ?? route.space}/${service}`) ?? []) {
        const group = grouped.byUnit.get(unit.key);
        if (group) found.set(group, [...(found.get(group) ?? []), route.marks]);
      }
  }
  return found;
}

const sum = (values: (number | undefined)[]): number | undefined => {
  const known = values.filter((value) => value !== undefined);
  return known.length === 0 ? undefined : known.reduce((total, value) => total + value, 0);
};
const all = (values: (number | undefined)[]): number | undefined =>
  values.length === 0 || values.includes(undefined) ? undefined : sum(values);
const isActive = ({ phase }: Pod) => phase !== 'Succeeded' && phase !== 'Failed';
const isStaying = (pod: Pod) => isActive(pod) && pod.deleting === undefined;

export const lostNodes = (snapshot: Snapshot): Set<string> =>
  new Set(snapshot.nodes.filter(({ ready }) => ready !== 'yes').map(({ name }) => name));

interface Health {
  state: State;
  problem?: string | undefined;
  since?: number | undefined;
}

export function unitHealth(unit: Unit, now: number, lost: ReadonlySet<string>): Health {
  if (unit.stopped || unit.wanted === 0) return { state: 'stopped' };
  const pods = unit.pods.filter(({ deleting }) => deleting === undefined);
  const problem = pods.map((pod) => problemOf(pod, now, lost)).find(Boolean);
  const readySince = pods.map((pod) => pod.readySince).filter((time) => time !== undefined);
  const since = readySince.length > 0 ? Math.max(...readySince) : undefined;
  if (unit.ready >= unit.wanted && unit.ready > 0) return { state: 'running', since, problem };
  if (unit.ready > 0)
    return {
      state: 'running',
      since,
      problem: problem ?? (unit.settled ? `${unit.ready} of ${unit.wanted} copies run` : undefined),
    };
  const newest = Math.max(0, ...pods.map(({ created }) => created ?? 0));
  const waits = pods.length === 0 ? !unit.stalled : pods.some((pod) => !isStuck(pod)) && now - newest < STARTING;
  if (waits && !problem) return { state: 'starting', since: newest || undefined };
  const failed = /forbidden|exceeded quota/.test(unit.stalled ?? '')
    ? 'Not allowed by a policy of the cluster'
    : undefined;
  return {
    state: 'down',
    since,
    problem: problem ?? failed ?? (pods.length === 0 ? 'No pod could be created' : 'Does not become ready'),
  };
}

const worst: State[] = ['down', 'starting', 'running', 'stopped'];
function groupHealth(group: Group, main: Unit | undefined, now: number, lost: ReadonlySet<string>): Health {
  const list = group.units.map((unit) => ({ unit, health: unitHealth(unit, now, lost) }));
  const own = list.find(({ unit }) => unit === main)?.health;
  if (own?.state === 'stopped') return own;
  const active = list.filter(({ health }) => health.state !== 'stopped');
  const bad = active.sort((a, b) => worst.indexOf(a.health.state) - worst.indexOf(b.health.state))[0];
  if (!bad) return { state: 'stopped' };
  const { health, unit } = bad;
  const named =
    unit !== main && health.problem && group.units.length > 1
      ? `${titleOf(unit.name)}: ${health.problem}`
      : health.problem;
  const since = health.state === 'running' ? own?.since : health.since;
  return { state: health.state, since, problem: named ?? active.map((one) => one.health.problem).find(Boolean) };
}

const chartOf = (labels: Record<string, string>): { chart?: string; chartVersion?: string } => {
  const [, chart, chartVersion] = /^(.*?)-(v?\d+\.\d+.*)$/.exec(labels['helm.sh/chart'] ?? labels.chart ?? '') ?? [];
  return chart && chartVersion ? { chart, chartVersion: chartVersion.replaceAll('_', '+') } : {};
};

export interface KnownChart {
  chart: string;
  version: string;
  icon?: string | undefined;
}
const letters = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
export function iconOf(own: string | undefined, names: string[], release: KnownChart | undefined): string | undefined {
  const isOfChart = release && names.some((name) => letters(name) === letters(release.chart));
  return [own, isOfChart ? release.icon : undefined].find((text) => /^https?:\/\//i.test(text ?? ''));
}

export interface Reading {
  snapshot: Snapshot;
  grouped: Grouped;
  usage: ReadonlyMap<string, PodUsage>;
  now: number;
  charts?: ReadonlyMap<string, KnownChart>;
  sources?: ReadonlyMap<string, string>;
}

export const isApp = (group: Group): boolean => group.units.length > 0;

export function readApps({ snapshot, grouped, usage, now, charts, sources }: Reading): AppDraft[] {
  const lost = lostNodes(snapshot);
  const marked = routeMarks(snapshot, grouped);
  const servicesOf = Map.groupBy(
    [...grouped.behind].flatMap(([id, units]) => units.map((unit) => ({ id, unit }))),
    ({ unit }) => grouped.byUnit.get(unit.key),
  );
  const services = new Map(snapshot.services.map((service) => [`${service.space}/${service.name}`, service]));
  return grouped.groups.filter(isApp).map((group) => {
    const main = mainUnit(group, grouped.behind);
    const marks = [...(marked.get(group) ?? []), ...group.units.map((unit) => unit.marks)];
    const homepage = (key: string) => marks.map((one) => one[`gethomepage.dev/${key}`]).find(Boolean);
    const pods = group.units.flatMap((unit) => unit.pods).filter(isStaying);
    const containers = pods.flatMap((pod) => pod.containers);
    const loads = pods.map(({ id }) => usage.get(id));
    const image =
      main?.images.find(({ name, image: one }) => name === main.name || parseImage(one).base === group.base) ??
      main?.images[0];
    const parsed = image ? parseImage(image.image) : undefined;
    const label = main?.labels['app.kubernetes.io/version'] ?? main?.podLabels['app.kubernetes.io/version'];
    const release = group.release && charts?.get(`${group.release.space}/${group.release.name}`);
    const chart = release ? { chart: release.chart, chartVersion: release.version } : main ? chartOf(main.labels) : {};
    const addresses = new Set<string>();
    for (const { id } of servicesOf.get(group) ?? []) {
      const service = services.get(id);
      if (!service) continue;
      const names = [
        `${service.name}.${service.space}`,
        `${service.name}.${service.space}.svc`,
        `${service.name}.${service.space}.svc.cluster.local`,
      ];
      for (const { inside } of service.ports)
        for (const host of [...names, service.clusterIp, ...service.entries])
          if (host) addresses.add(`${host}:${inside}`);
    }
    const health = groupHealth(group, main, now, lost);
    const given = group.name ?? titleOf(group.base);
    const service = (image && findService(image.image)) || serviceNamed(given);
    const own = homepage('icon');
    const icon = iconOf(own, [given, group.base], release || undefined);
    const logo = own && !own.includes('/') ? own.replace(/\.(png|svg|webp)$/, '') : logoOf(image?.image, given);
    return {
      id: group.id,
      name: homepage('name') ?? properName(given, service),
      ...(logo ? { logo } : {}),
      ...(icon ? { icon } : {}),
      state: health.state,
      since: health.since,
      problem: health.problem,
      about: homepage('description'),
      category: group.system ? 'System' : (homepage('group') ?? categoryOf(service)) || undefined,
      version: group.bundled ? snapshot.version : (versionOf(parsed?.tag) ?? label),
      image: group.bundled ? undefined : parsed?.name,
      cpu: sum(loads.map((load) => load?.cpu)),
      cpuLimit: all(containers.map(({ cpuLimit }) => cpuLimit)),
      memory: sum(loads.map((load) => load?.memory)),
      memoryLimit: all(containers.map(({ memoryLimit }) => memoryLimit)),
      memoryReserved: sum(containers.map(({ memory }) => memory)),
      restarts: containers.reduce((total, { restarts }) => total + restarts, 0),
      replicas: main?.kind === 'DaemonSet' || group.bundled ? undefined : main?.wanted,
      ready: main?.kind === 'DaemonSet' || group.bundled ? undefined : main && Math.min(main.ready, main.wanted),
      machines: [...new Set(pods.map(({ node }) => node).filter((node): node is string => Boolean(node)))],
      platform: PLATFORM,
      origin:
        group.release || chart.chart
          ? ('chart' as const)
          : main?.kind === 'VirtualMachine'
            ? ('machine' as const)
            : ('workload' as const),
      ...chart,
      chartSource: group.release && chart.chart ? sources?.get(chart.chart) : undefined,
      space: group.space,
      createdAt: main?.created,
      addresses: [...addresses].slice(0, 60),
      ...(group.bundled ? { cannot: ['stop', 'start', 'restart', 'remove', 'setup'] } : {}),
    };
  });
}

function partState(pod: Pod, now: number, lost: ReadonlySet<string>): Health {
  const problem = problemOf(pod, now, lost);
  const since = pod.ready ? pod.readySince : pod.started;
  if (pod.deleting !== undefined) return { state: lost.has(pod.node ?? '') ? 'down' : 'stopped', since, problem };
  if (pod.ready) return { state: 'running', since, problem: lost.has(pod.node ?? '') ? problem : undefined };
  if (problem || isStuck(pod)) return { state: 'down', since, problem };
  return { state: 'starting', since };
}

export function mainContainer(unit: Unit, pod: Pod): Container | undefined {
  return pod.containers.find(({ name }) => name === unit.name) ?? pod.containers[0];
}

function sideState(container: Container, pod: Pod, now: number, lost: ReadonlySet<string>): Health {
  if (pod.deleting !== undefined || container.state === 'unknown') return partState(pod, now, lost);
  const problem = problemOf({ ...pod, inits: [], containers: [container] }, now, lost);
  if (container.ready) return { state: 'running', since: container.since };
  return problem ? { state: 'down', since: container.since, problem } : { state: 'starting', since: container.since };
}

export function readParts({ snapshot, grouped, usage, now }: Reading): PartDraft[] {
  const lost = lostNodes(snapshot);
  return grouped.units.flatMap((unit) => {
    const group = grouped.byUnit.get(unit.key);
    const shown = unit.pods.some(isActive) ? unit.pods.filter(isActive) : unit.pods;
    return shown.flatMap((pod) => {
      const main = mainContainer(unit, pod);
      const loads = usage.get(pod.id)?.containers;
      const sides = [
        ...pod.containers.filter((container) => container !== main),
        ...pod.inits.filter(({ state }) => state === 'running'),
      ];
      return [...(main ? [main] : []), ...sides].map((container): PartDraft => {
        const isMain = container === main;
        const image = parseImage(container.image);
        return {
          id: isMain ? `${pod.space}/${pod.name}` : `${pod.space}/${pod.name}/${container.name}`,
          name: isMain ? pod.name : `${pod.name}/${container.name}`,
          app: group?.id,
          machine: pod.node,
          ...(isMain ? partState(pod, now, lost) : sideState(container, pod, now, lost)),
          type: isMain ? 'pod' : 'container',
          startedAt: container.state === 'running' ? container.since : pod.started,
          exitCode: container.exit ?? container.last?.exit,
          restarts: container.restarts,
          image: image.name,
          version: image.tag,
          digest: container.digest,
          cpu: loads?.[container.name]?.cpu,
          cpuLimit: container.cpuLimit,
          memory: loads?.[container.name]?.memory,
          memoryLimit: container.memoryLimit,
          memoryReserved: container.memory,
          platform: PLATFORM,
          volumes: isMain ? pod.claims.map((claim) => `${pod.space}/${claim}`) : undefined,
          ports: container.ports.map(({ inside, outside, protocol }) => ({
            inside,
            ...(outside ? { outside } : {}),
            protocol,
          })),
          devices: container.devices.length > 0 ? container.devices : undefined,
          mounts:
            container.mounts.length > 0
              ? container.mounts.map(({ inside, outside, claim }) => ({
                  inside,
                  ...(outside ? { outside } : {}),
                  ...(claim ? { volume: `${pod.space}/${claim}` } : {}),
                }))
              : undefined,
          everywhere: unit.kind === 'DaemonSet' || undefined,
        };
      });
    });
  });
}
