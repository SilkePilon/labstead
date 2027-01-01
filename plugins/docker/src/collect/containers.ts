import type { app, Draft, part } from '@labstead/sdk';
import { categoryOf, logoOf } from '../../../_apps/services.ts';
import { findAddresses, readPorts } from '../apps/addresses.ts';
import { withTag } from '../apps/image.ts';
import { compose, readGiven } from '../apps/labels.ts';
import { type Condition, joinStates, readState, readTime } from '../apps/state.ts';
import type { Unit } from '../apps/unit.ts';
import { readVersion } from '../apps/version.ts';
import { each } from '../engine/pool.ts';
import { type Rights, readRights, refused } from '../engine/rights.ts';
import type { AnyLab, Info, Inspect } from '../engine/types.ts';
import { lastFacts } from '../host/facts.ts';
import { sweepHelpers } from '../host/helper.ts';
import { looksAfter } from '../host/site.ts';
import { findRepo } from '../setup/repo.ts';
import { machineId, platformId } from './ids.ts';
import { look, type Named } from './look.ts';
import { findIps, makeMachine, makePlatform, readInfo } from './machine.ts';
import { owners } from './owners.ts';
import { readUsage, type Usage } from './stats.ts';
import { volumesOf } from './volume-ids.ts';

type App = Draft<typeof app>;
type Part = Draft<typeof part>;

const limits = (details: Inspect | undefined) => {
  const { Memory, MemoryReservation, NanoCpus, CpuQuota, CpuPeriod } = details?.HostConfig ?? {};
  const cpu = NanoCpus ? NanoCpus / 1e9 : CpuQuota && CpuQuota > 0 ? CpuQuota / (CpuPeriod || 100_000) : undefined;
  return {
    ...(Memory ? { memoryLimit: Memory } : {}),
    ...(MemoryReservation ? { memoryReserved: MemoryReservation } : {}),
    ...(cpu ? { cpuLimit: cpu } : {}),
  };
};

const createdAt = ({ seen, details }: Unit) =>
  readTime(details?.Created) ?? (typeof seen.Created === 'number' ? seen.Created * 1000 : undefined);
const networksOf = ({ seen, details }: Unit) => {
  const names = Object.keys(details?.NetworkSettings.Networks ?? seen.NetworkSettings?.Networks ?? {});
  return names.length > 0 ? { networks: names } : {};
};
const mountsOf = ({ details, seen }: Unit) => {
  const mounts = (details?.Mounts ?? seen.Mounts ?? []).filter(({ Source }) => Source);
  const known = new Set(volumesOf({ details, seen }));
  return mounts.length > 0
    ? {
        mounts: mounts.map(({ Destination, Source, Name }) => {
          const volume = [Name, Source].find((id) => id !== undefined && known.has(id));
          return { inside: Destination, outside: Source, ...(volume ? { volume } : {}) };
        }),
      }
    : {};
};
const devicesOf = ({ details }: Unit) => {
  const paths = (details?.HostConfig.Devices ?? []).map(({ PathOnHost }) => PathOnHost);
  const gpu = (details?.HostConfig.DeviceRequests ?? []).some(({ Capabilities }) =>
    (Capabilities ?? []).flat().includes('gpu'),
  );
  const all = [...paths, ...(gpu ? ['/dev/nvidia0'] : [])];
  return all.length > 0 ? { devices: all } : {};
};

function makePart(
  unit: Unit,
  appId: string,
  { detail, ...condition }: Condition,
  usage: Usage | undefined,
  cannot: string[],
): Part {
  const startedAt = readTime(unit.details?.State.StartedAt);
  const { image, tag } = withTag(unit.image);
  const volumes = volumesOf(unit);
  const ports = readPorts(unit).map(({ inside, outside, protocol }) => ({
    inside,
    protocol,
    ...(outside ? { outside } : {}),
  }));
  return {
    id: unit.id,
    name: unit.name,
    app: appId,
    machine: machineId,
    platform: platformId,
    type: 'container',
    ...condition,
    ...(detail ? { problem: `${condition.problem}: ${detail}` } : {}),
    ...(startedAt && condition.state !== 'stopped' ? { startedAt } : {}),
    restarts: unit.details?.RestartCount ?? 0,
    image,
    version: tag,
    digest: unit.seen.ImageID,
    containerId: unit.seen.Id,
    ...usage,
    ...limits(unit.details),
    ...(volumes.length > 0 ? { volumes } : {}),
    ...(ports.length > 0 ? { ports } : {}),
    ...networksOf(unit),
    ...mountsOf(unit),
    ...devicesOf(unit),
    ...(cannot.length > 0 ? { cannot } : {}),
  };
}

const sum = (values: (number | undefined)[]) => {
  const known = values.filter((value) => value !== undefined);
  return known.length > 0 ? known.reduce((total, value) => total + value, 0) : undefined;
};
const defined = <T extends object>(value: T) =>
  Object.fromEntries(Object.entries(value).filter(([, one]) => one !== undefined)) as {
    [K in keyof T]: Exclude<T[K], undefined>;
  };

interface Around {
  info: Info | undefined;
  usage: Map<string, Usage>;
  ips: string[];
  cannot: string[];
}

function makeApp(group: Named, parts: Part[], around: Around): App {
  const { main, units, space, name, id } = group;
  const {
    exitCode: _exitCode,
    detail: _detail,
    ...condition
  } = joinStates(
    readState(main),
    units
      .filter((unit) => unit !== main)
      .map((unit) => ({ name: unit.place.service ?? unit.name, condition: readState(unit) })),
  );
  const given = readGiven(main.labels);
  const { link, addresses, hosts } = findAddresses(group, { ips: around.ips });
  const { image } = withTag(main.image);
  const category = given.group ?? categoryOf(main.service);
  const all = (pick: 'memoryLimit' | 'cpuLimit' | 'memoryReserved') =>
    parts.every((part) => part[pick] !== undefined) ? sum(parts.map((part) => part[pick])) : undefined;
  const file = main.labels[compose.files]?.split(',')[0];
  const copies = units.filter(
    (unit) => unit.place.service === main.place.service && unit.place.project === main.place.project,
  );
  return {
    id,
    name,
    machine: machineId,
    machines: [machineId],
    platform: platformId,
    ...condition,
    ...defined({
      link,
      logo: given.logo ?? logoOf(main.image, name),
      icon: given.icon,
      about: given.about,
      category: category || undefined,
      version: readVersion(main),
      image,
      cpu: sum(parts.map((part) => part.cpu)),
      cpuLimit: all('cpuLimit'),
      memory: sum(parts.map((part) => part.memory)),
      memoryLimit: all('memoryLimit'),
      memoryReserved: all('memoryReserved'),
      restarts: sum(parts.map((part) => part.restarts)),
      replicas: copies.length > 1 ? copies.length : undefined,
      ready: copies.length > 1 ? copies.filter((unit) => readState(unit).state === 'running').length : undefined,
      space,
      file,
      createdAt: createdAt(main),
    }),
    origin: main.place.origin,
    ...(addresses.length > 0 ? { addresses } : {}),
    ...(hosts.length > 0 ? { hosts } : {}),
    ...(around.cannot.length > 0 ? { cannot: around.cannot } : {}),
  };
}

const offered = new Set(['start', 'stop', 'restart', 'remove', 'terminal', 'files', 'setup']);

function cannotOf(unit: Unit, rights: Rights): string[] {
  const list = refused(rights).filter((name) => offered.has(name));
  if (unit.place.origin === 'service' && !list.includes('setup')) list.push('setup');
  if (!rights.exec) list.push('run');
  if (!rights.exec || refused(rights).includes('setup')) list.push('beside');
  list.push(...(looksAfter(unit) ? ['stop', 'remove'] : ['joinNetwork']));
  return [...new Set(list)];
}

export async function collectContainers(lab: AnyLab) {
  const rights = await readRights(lab);
  const [view, info] = await Promise.all([look(lab), rights.info ? readInfo(lab) : undefined]);
  const around: Around = {
    info,
    usage: await readUsage(lab, view.list),
    ips: findIps(lab, info, lastFacts()),
    cannot: [],
  };
  const parts: Part[] = [];
  owners.clear();
  if (rights.remove) await sweepHelpers(lab, view.helpers);
  const apps = view.groups.map((group) => {
    const own = group.units.map((unit) =>
      makePart(unit, group.id, readState(unit), around.usage.get(unit.seen.Id), cannotOf(unit, rights)),
    );
    parts.push(...own);
    for (const unit of group.units) owners.set(unit.name, { app: group.id, name: group.name, part: unit.name });
    const cannot = cannotOf(group.main, rights).filter((name) => offered.has(name) && name !== 'remove');
    return makeApp(group, own, { ...around, cannot });
  });
  return {
    platform: await makePlatform(lab, info),
    ...(info ? { machine: await makeMachine(lab, info, !refused(rights).includes('run')) } : {}),
    app: apps,
    part: parts,
  };
}

export async function collectRepos(lab: AnyLab): Promise<{ app: App[] }> {
  const rights = await readRights(lab);
  if (refused(rights).includes('setup')) return { app: [] };
  const { groups } = await look(lab);
  const found = await each(groups, async ({ id, main }) => ({ id, ...(await findRepo(lab, main)) }), 3);
  return { app: found.filter((one) => 'repo' in one) as unknown as App[] };
}
