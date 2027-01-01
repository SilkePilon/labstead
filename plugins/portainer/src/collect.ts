import type { app, Draft, machine, part, platform } from '@labstead/sdk';
import { type Any, pageAt } from '../../_media/api.ts';
import { findAddresses, readPorts } from '../../docker/src/apps/addresses.ts';
import { withTag } from '../../docker/src/apps/image.ts';
import { readGiven } from '../../docker/src/apps/labels.ts';
import { joinStates, readState, readTime } from '../../docker/src/apps/state.ts';
import type { Unit } from '../../docker/src/apps/unit.ts';
import { readVersion } from '../../docker/src/apps/version.ts';
import { readCpu, readMemory } from '../../docker/src/collect/stats.ts';
import type { Stats } from '../../docker/src/engine/types.ts';
import { looksAfter } from '../../docker/src/host/site.ts';
import { type Host, inEnvironment, type Named, readHosts, type Stack } from './environments.ts';

type App = Draft<typeof app>;
type Part = Draft<typeof part>;
type Machine = Draft<typeof machine>;
type Platform = Draft<typeof platform>;

const AT_ONCE = 8;
const ownImage = /(^|\/)portainer\/portainer(-ce|-ee)?$/;
const archs: Record<string, Machine['arch']> = { x86_64: 'amd64', aarch64: 'arm64', armv7l: 'arm', armv6l: 'arm' };

let hosts: Host[] = [];

export const isOwn = (unit: Unit) => looksAfter(unit) || ownImage.test(withTag(unit.image).image);
const hostOf = (address: string | undefined) => {
  const text = address?.trim();
  if (!text || /^(unix|npipe):|^\//.test(text)) return undefined;
  const url = text.includes('://') ? text.replace(/^\w+:/, 'http:') : `http://${text}`;
  return URL.canParse(url) ? new URL(url).hostname : undefined;
};
const ipOf = (lab: Any, { environment }: Host) =>
  hostOf(environment.PublicURL) ?? hostOf(environment.URL) ?? hostOf(pageAt(lab, '/'));

export const stackOf = ({ stacks }: Pick<Host, 'stacks'>, space: string | undefined): Stack | undefined =>
  space === undefined ? undefined : stacks.find(({ Name }) => Name === space);

function partOf(lab: Any, { environment }: Host, group: Named, unit: Unit): Part {
  const { detail: _detail, ...condition } = readState(unit);
  const { image, tag } = withTag(unit.image);
  const startedAt = readTime(unit.details?.State.StartedAt);
  const ports = readPorts(unit).map(({ inside, outside, protocol }) => ({
    inside,
    protocol,
    ...(outside && { outside }),
  }));
  return {
    id: `${environment.Id}/${unit.id}`,
    name: unit.name,
    app: `${environment.Id}/${group.id}`,
    machine: String(environment.Id),
    platform: String(environment.Id),
    link: pageAt(lab, `/#!/${environment.Id}/docker/containers/${unit.seen.Id}`),
    type: 'container',
    ...condition,
    startedAt: condition.state === 'stopped' ? undefined : startedAt,
    restarts: unit.details?.RestartCount,
    image,
    version: tag,
    digest: unit.seen.ImageID,
    containerId: unit.seen.Id,
    ports: ports.length > 0 ? ports : undefined,
    cannot: isOwn(unit) ? ['stop'] : undefined,
  };
}

function appOf(lab: Any, host: Host, group: Named): App {
  const { main, units, space, id, name } = group;
  const id0 = String(host.environment.Id);
  const {
    exitCode: _code,
    detail: _detail,
    ...condition
  } = joinStates(
    readState(main),
    units
      .filter((unit) => unit !== main)
      .map((unit) => ({ name: unit.place.service ?? unit.name, condition: readState(unit) })),
  );
  const given = readGiven(main.labels);
  const ip = ipOf(lab, host);
  const { link, addresses, hosts: names } = findAddresses(group, { ips: ip ? [ip] : [] });
  return {
    id: `${id0}/${id}`,
    name,
    machine: id0,
    machines: [id0],
    platform: id0,
    ...condition,
    link,
    logo: given.logo ?? main.service?.logo,
    about: given.about,
    category: given.group ?? (main.service?.group === 'Other' ? undefined : main.service?.group),
    version: readVersion(main),
    image: withTag(main.image).image,
    space,
    origin: main.place.origin,
    addresses: addresses.length > 0 ? addresses : undefined,
    hosts: names.length > 0 ? names : undefined,
    cannot: [...(units.some(isOwn) ? ['stop'] : []), ...(stackOf(host, space) ? [] : ['updateStack'])],
  };
}

function machineOf({ environment, isUp, info }: Host): Machine {
  const [, os, osVersion] =
    /^(.*?)(?: GNU\/Linux| Linux)?(?: v?(\d[\w.]*).*)?$/.exec(info?.OperatingSystem ?? '') ?? [];
  return {
    id: String(environment.Id),
    name: info?.Name || environment.Name,
    state: isUp ? 'online' : 'offline',
    type: 'physical',
    platform: String(environment.Id),
    hostnames: info?.Name ? [info.Name] : undefined,
    threads: info?.NCPU || undefined,
    memorySize: info?.MemTotal || undefined,
    arch: archs[info?.Architecture ?? ''],
    os: os || undefined,
    osVersion: info?.OSVersion || osVersion || undefined,
    kernel: info?.KernelVersion || undefined,
  };
}

const platformOf = ({ environment, isUp, info }: Host): Platform => ({
  id: String(environment.Id),
  name: environment.Name,
  logo: 'docker',
  state: isUp ? 'online' : 'offline',
  type: 'containers',
  version: info?.ServerVersion || undefined,
  machine: String(environment.Id),
  machines: [String(environment.Id)],
  shared: false,
});

export async function collectHosts(lab: Any) {
  hosts = await readHosts(lab);
  return {
    platform: hosts.map(platformOf),
    machine: hosts.map(machineOf),
    app: hosts.flatMap((host) => host.groups.map((group) => appOf(lab, host, group))),
    part: hosts.flatMap((host) =>
      host.groups.flatMap((group) => group.units.map((unit) => partOf(lab, host, group, unit))),
    ),
  };
}

const sampleOf = (at: string | undefined, stats: Stats['cpu_stats'] | undefined) => {
  const used = stats?.cpu_usage?.total_usage;
  const time = Date.parse(at ?? '');
  return used === undefined || !(time > 0) ? undefined : { at: time, used, system: stats?.system_cpu_usage ?? 0 };
};

async function usageOf(lab: Any, environment: number, unit: Unit) {
  const stats = await inEnvironment(lab, environment)
    .get<Stats>(`/containers/${unit.seen.Id}/stats`, { query: { stream: false }, timeout: '12s' })
    .catch(() => undefined);
  if (!stats) return undefined;
  const [before, after] = [sampleOf(stats.preread, stats.precpu_stats), sampleOf(stats.read, stats.cpu_stats)];
  return { cpu: before && after ? readCpu(before, after) : undefined, memory: readMemory(stats) };
}

export async function collectUsage(lab: Any) {
  const running = hosts.flatMap(({ environment, groups }) =>
    groups.flatMap((group) =>
      group.units
        .filter(({ seen }) => seen.State === 'running')
        .map((unit) => ({ environment: environment.Id, app: `${environment.Id}/${group.id}`, unit })),
    ),
  );
  const parts: { id: string; cpu?: number; memory?: number }[] = [];
  const apps = new Map<string, { cpu?: number; memory?: number }>();
  for (let start = 0; start < running.length; start += AT_ONCE)
    await Promise.all(
      running.slice(start, start + AT_ONCE).map(async ({ environment, app: owner, unit }) => {
        const usage = await usageOf(lab, environment, unit);
        if (!usage) return;
        parts.push({ id: `${environment}/${unit.id}`, ...usage });
        const sum = apps.get(owner) ?? {};
        if (usage.cpu !== undefined) sum.cpu = (sum.cpu ?? 0) + usage.cpu;
        if (usage.memory !== undefined) sum.memory = (sum.memory ?? 0) + usage.memory;
        apps.set(owner, sum);
      }),
    );
  return { part: parts as Part[], app: [...apps].map(([id, usage]) => ({ id, ...usage })) as App[] };
}
