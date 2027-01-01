import { type app, type Draft, type Item, type LogLine, type LogQuery, part } from '@labstead/sdk';
import { startOrder } from '../../docker/src/act/order.ts';
import { findAddresses, readPorts } from '../../docker/src/apps/addresses.ts';
import { type Group, groupUnits } from '../../docker/src/apps/group.ts';
import { withTag } from '../../docker/src/apps/image.ts';
import { readGiven } from '../../docker/src/apps/labels.ts';
import { nameGroups } from '../../docker/src/apps/names.ts';
import { joinStates, readState, readTime } from '../../docker/src/apps/state.ts';
import { makeUnit, type Unit } from '../../docker/src/apps/unit.ts';
import { readVersion } from '../../docker/src/apps/version.ts';
import { readCpu, readMemory } from '../../docker/src/collect/stats.ts';
import { each } from '../../docker/src/engine/pool.ts';
import type { ContainerState, Inspect, Stats } from '../../docker/src/engine/types.ts';
import { looksAfter } from '../../docker/src/host/site.ts';
import { timeOf } from './clock.ts';
import { DsmError, dsm, maybe } from './dsm.ts';
import type { NasLab } from './options.ts';

type App = Draft<typeof app>;
type Part = Draft<typeof part>;

const CONTAINER = 'SYNO.Docker.Container';
const SYSTEM = 'system';
const AT_ONCE = 4;
const noPods = new Map<string, string>();

interface Seen {
  id: string;
  name: string;
  image: string;
  status: string;
  up_status?: string;
  created?: number;
  is_package?: boolean;
  Labels?: Record<string, string> | null;
  State?: ContainerState;
}
interface Held {
  unit: Unit;
  isPackage: boolean;
}

const inspected = new Map<string, { mark: string; details: Inspect }>();

async function detailsOf(lab: NasLab, one: Seen): Promise<Inspect | undefined> {
  const mark = `${one.status} ${one.State?.StartedAt ?? ''} ${one.State?.Status ?? ''}`;
  const known = inspected.get(one.id);
  if (known?.mark === mark) return known.details;
  const found = await maybe(dsm<{ details: Inspect }>(lab, CONTAINER, 'get', { name: one.name }));
  if (!found?.details?.State) return undefined;
  inspected.set(one.id, { mark, details: found.details });
  return found.details;
}

export async function readUnits(lab: NasLab): Promise<Held[]> {
  const { containers } = await dsm<{ containers: Seen[] }>(lab, CONTAINER, 'list', {
    limit: -1,
    offset: 0,
    type: 'all',
  });
  for (const id of inspected.keys()) if (!containers.some((one) => one.id === id)) inspected.delete(id);
  return each(
    containers,
    async (one): Promise<Held> => {
      const details = await detailsOf(lab, one);
      const state = one.State?.Status ?? details?.State.Status ?? (one.status === 'running' ? 'running' : 'exited');
      const unit = makeUnit(
        {
          Id: one.id,
          Names: [`/${one.name}`],
          Image: one.image,
          ImageID: details?.Image ?? '',
          Created: one.created ?? 0,
          Ports: null,
          Labels: one.Labels ?? details?.Config.Labels ?? null,
          State: state,
          Status: one.up_status ?? '',
        },
        details,
        noPods,
      );
      return { unit, isPackage: one.is_package === true };
    },
    AT_ONCE,
  );
}

const seenElsewhere = async (lab: NasLab): Promise<Set<string>> =>
  new Set(
    (await lab.items(part))
      .filter(({ from }) => from.some(({ plugin }) => plugin !== 'synology'))
      .flatMap(({ containerId }) => containerId ?? []),
  );

interface Sample {
  at: number;
  used: number;
  system: number;
}
const samples = new Map<string, Sample>();

function usageOf(id: string, stats: Stats | undefined): { cpu?: number; memory?: number } {
  if (!stats) return {};
  const at = Date.parse(stats.read);
  const used = stats.cpu_stats?.cpu_usage?.total_usage;
  const now = at > 0 && used !== undefined ? { at, used, system: 0 } : undefined;
  const before = samples.get(id);
  if (now) samples.set(id, now);
  return { cpu: before && now ? readCpu(before, now) : undefined, memory: readMemory(stats) };
}

const fixedBy = ({ unit, isPackage }: Held) => isPackage || looksAfter(unit);

function partOf(held: Held, owner: string, usage: ReturnType<typeof usageOf>): Part {
  const { unit } = held;
  const { detail: _detail, ...condition } = readState(unit);
  const { image, tag } = withTag(unit.image);
  const ports = readPorts(unit);
  return {
    id: unit.id,
    name: unit.name,
    app: owner,
    machine: SYSTEM,
    platform: SYSTEM,
    type: 'container',
    ...condition,
    startedAt: condition.state === 'stopped' ? undefined : readTime(unit.details?.State.StartedAt),
    restarts: unit.details?.RestartCount,
    image,
    version: tag,
    digest: unit.seen.ImageID || undefined,
    containerId: unit.seen.Id,
    ...usage,
    ports: ports.length > 0 ? ports.map(({ ip: _ip, ...port }) => port) : undefined,
    cannot: [...(fixedBy(held) ? ['stop'] : []), 'remove'],
  };
}

function appOf(group: Group, name: string, ips: string[], fixed: boolean, usages: ReturnType<typeof usageOf>[]): App {
  const { main, units, space, id } = group;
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
  const { link, addresses, hosts } = findAddresses(group, { ips });
  const sum = (field: 'cpu' | 'memory') => {
    const values = usages.flatMap((usage) => usage[field] ?? []);
    return values.length > 0 ? values.reduce((all, value) => all + value, 0) : undefined;
  };
  return {
    id,
    name,
    machine: SYSTEM,
    machines: [SYSTEM],
    platform: SYSTEM,
    ...condition,
    link,
    logo: given.logo ?? main.service?.logo,
    about: given.about,
    category: given.group ?? (main.service?.group === 'Other' ? undefined : main.service?.group),
    version: readVersion(main),
    image: withTag(main.image).image,
    cpu: sum('cpu'),
    memory: sum('memory'),
    space,
    origin: main.place.origin,
    addresses: addresses.length > 0 ? addresses : undefined,
    hosts: hosts.length > 0 ? hosts : undefined,
    cannot: fixed ? ['stop'] : undefined,
  };
}

const hostOf = (address: string) => /^(?:[a-z]+:\/\/)?(\[[^\]]+\]|[^:/]+)/i.exec(address.trim())?.[1] ?? '';

export async function collectContainers(lab: NasLab): Promise<{ app: App[]; part: Part[] }> {
  const [found, stats, elsewhere] = await Promise.all([
    maybe(readUnits(lab)),
    maybe(dsm<Record<string, Stats>>(lab, CONTAINER, 'stats')),
    seenElsewhere(lab),
  ]);
  if (!found || found.some(({ unit }) => elsewhere.has(unit.seen.Id))) return { app: [], part: [] };
  const byUnit = new Map(found.map((held) => [held.unit, held]));
  const groups = groupUnits(found.map(({ unit }) => unit));
  const names = nameGroups(groups);
  const usages = new Map(found.map(({ unit }) => [unit, usageOf(unit.seen.Id, stats?.[unit.seen.Id])]));
  const ips = [hostOf(lab.config.address)];
  return {
    app: groups.map((group) =>
      appOf(
        group,
        names.get(group)!,
        ips,
        group.units.some((unit) => fixedBy(byUnit.get(unit)!)),
        group.units.map((unit) => usages.get(unit)!),
      ),
    ),
    part: groups.flatMap((group) => group.units.map((unit) => partOf(byUnit.get(unit)!, group.id, usages.get(unit)!))),
  };
}

type Target = Pick<Item, 'id' | 'kind'>;

async function unitsOf(lab: NasLab, { id, kind }: Target): Promise<Held[]> {
  const found = await readUnits(lab);
  const units = found.map(({ unit }) => unit);
  const wanted = kind === 'app' ? groupUnits(units).find((group) => group.id === id)?.units : undefined;
  const chosen = wanted ?? (kind === 'part' ? units.filter((unit) => unit.id === id) : []);
  if (chosen.length === 0) throw new Error('This container no longer exists');
  return startOrder(chosen).map((unit) => found.find((held) => held.unit === unit)!);
}

const isOn = ({ unit }: Held) => unit.seen.State === 'running' || unit.seen.State === 'restarting';

export async function changeContainers(lab: NasLab, item: Target, way: 'start' | 'stop' | 'restart') {
  const ordered = await unitsOf(lab, item);
  if (way === 'stop' && ordered.some(fixedBy)) throw new Error('This container belongs to a package. Stop it in DSM');
  const chosen =
    way === 'start' ? ordered.filter((one) => !isOn(one)) : way === 'stop' ? ordered.reverse().filter(isOn) : ordered;
  for (const [index, { unit }] of chosen.entries()) {
    lab.step(unit.name, (100 * index) / chosen.length);
    await dsm(lab, CONTAINER, way, { name: unit.name, timeout: '90s' });
  }
  lab.refresh('apps');
}

interface Logged {
  logs: { created: string; text: string; stream: string }[];
}

const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);
async function linesOf(lab: NasLab, name: string, { lines = 200, search = '' }: LogQuery): Promise<Logged['logs']> {
  const common = { name, sort_dir: 'DESC', limit: lines, offset: 0 };
  const api = 'SYNO.Docker.Container.Log';
  const { logs } = await dsm<Logged>(lab, api, 'get', {
    ...common,
    from: '',
    to: '',
    level: '',
    keyword: search,
  }).catch((error: unknown) => {
    if (error instanceof DsmError && [114, 120].includes(error.number))
      return dsm<Logged>(lab, api, 'get', { ...common, date: dayOf(Date.now()) });
    throw error;
  });
  return logs;
}

export async function readLogs(lab: NasLab, { item, query }: { item: Item; query: LogQuery }): Promise<LogLine[]> {
  const units = await unitsOf(lab, item);
  const wanted = query.search?.toLowerCase();
  const found = await Promise.all(
    units.map(async ({ unit }) =>
      (await linesOf(lab, unit.name, query)).map(({ created, text }): LogLine => {
        const parsed = Date.parse(created);
        const time = Number.isNaN(parsed) ? timeOf(created) : parsed;
        return {
          text: text.trimEnd(),
          ...(time === undefined ? {} : { time }),
          ...(units.length > 1 ? { from: unit.name } : {}),
        };
      }),
    ),
  );
  return found
    .flat()
    .filter(({ text }) => !wanted || text.toLowerCase().includes(wanted))
    .sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
}
