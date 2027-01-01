import { type app, type Draft, type Item, type LogLine, type LogQuery, part, type update } from '@labstead/sdk';
import { startOrder } from '../../docker/src/act/order.ts';
import { findAddresses, readPorts } from '../../docker/src/apps/addresses.ts';
import { type Group, groupUnits } from '../../docker/src/apps/group.ts';
import { withTag } from '../../docker/src/apps/image.ts';
import { readGiven } from '../../docker/src/apps/labels.ts';
import { nameGroups } from '../../docker/src/apps/names.ts';
import { joinStates, readState } from '../../docker/src/apps/state.ts';
import { makeUnit, type Unit } from '../../docker/src/apps/unit.ts';
import { readVersion } from '../../docker/src/apps/version.ts';
import { looksAfter } from '../../docker/src/host/site.ts';
import { ask, bareId, change, isTooOld } from './graph.ts';
import type { NasLab } from './options.ts';
import type { Container } from './shapes.ts';
import { hostOf, measure, usage } from './usage.ts';

type App = Draft<typeof app>;
type Part = Draft<typeof part>;

const SYSTEM = 'system';
const UPDATE = 'image/';
const noPods = new Map<string, string>();
const wanted = {
  docker: {
    containers: {
      id: true,
      names: true,
      image: true,
      imageId: true,
      created: true,
      ports: { ip: true, privatePort: true, publicPort: true, type: true },
      labels: true,
      state: true,
      status: true,
      hostConfig: { networkMode: true },
      isUpdateAvailable: true,
    },
  },
} as const;

const stateOf = ({ state, status }: Container) => {
  if (state === 'PAUSED') return 'paused';
  if (/^Restarting/i.test(status)) return 'restarting';
  if (/^Created/i.test(status)) return 'created';
  if (/^Dead/i.test(status)) return 'dead';
  return state === 'RUNNING' ? 'running' : 'exited';
};

const unitOf = (one: Container): Unit =>
  makeUnit(
    {
      Id: bareId(one.id),
      Names: one.names,
      Image: one.image,
      ImageID: one.imageId,
      Created: one.created,
      Ports: (one.ports ?? []).flatMap(({ ip, privatePort, publicPort, type }) =>
        privatePort
          ? [
              {
                PrivatePort: privatePort,
                Type: type.toLowerCase(),
                ...(publicPort ? { PublicPort: publicPort } : {}),
                ...(ip ? { IP: ip } : {}),
              },
            ]
          : [],
      ),
      Labels: one.labels ?? null,
      State: stateOf(one),
      Status: one.status,
      HostConfig: { NetworkMode: one.hostConfig?.networkMode ?? '' },
    },
    undefined,
    noPods,
  );

interface Seen {
  units: Unit[];
  groups: Group[];
  old: Set<string>;
}

async function read(lab: NasLab): Promise<Seen> {
  const { docker } = await ask<{ docker: { containers: Container[] } | null }>(lab, 'containers', wanted);
  const containers = docker?.containers ?? [];
  const units = containers.map(unitOf);
  return {
    units,
    groups: groupUnits(units),
    old: new Set(containers.filter((one) => one.isUpdateAvailable).map(({ id }) => bareId(id))),
  };
}

const seenElsewhere = async (lab: NasLab, units: Unit[]): Promise<boolean> => {
  const known = new Set(
    (await lab.items(part))
      .filter(({ from }) => from.some(({ plugin }) => plugin !== 'unraid'))
      .flatMap(({ containerId }) => containerId ?? []),
  );
  return units.some(({ seen }) => known.has(seen.Id));
};

function partOf(unit: Unit, owner: string): Part {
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
    image,
    version: tag,
    digest: unit.seen.ImageID || undefined,
    containerId: unit.seen.Id,
    ...usage.get(unit.seen.Id),
    ports: ports.length > 0 ? ports.map(({ ip: _ip, ...port }) => port) : undefined,
    cannot: [...(looksAfter(unit) ? ['stop'] : []), 'remove'],
  };
}

function appOf(group: Group, name: string, ips: string[]): App {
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
    const values = units.flatMap(({ seen }) => usage.get(seen.Id)?.[field] ?? []);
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
    logo: main.service?.logo ?? given.logo,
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
    cannot: units.some(looksAfter) ? ['stop'] : undefined,
  };
}

const updateOf = (unit: Unit, owner: Group, name: string): Draft<typeof update> => {
  const { image, tag } = withTag(unit.image);
  const mine = owner.main === unit;
  return {
    id: UPDATE + unit.seen.Id,
    name: mine ? name : unit.name,
    app: owner.id,
    part: unit.id,
    machine: SYSTEM,
    platform: SYSTEM,
    state: 'ready',
    type: 'app',
    installed: tag,
    available: tag,
    size: 'build',
    tracking: 'digest',
    source: image,
    affects: [owner.id],
    needs: ['restart'],
    undo: false,
  };
};

export async function collectApps(lab: NasLab) {
  const { units, groups, old } = await read(lab);
  if (await seenElsewhere(lab, units)) return { app: [], part: [], update: [] };
  const names = nameGroups(groups);
  const ips = [hostOf(lab.config.address)];
  return {
    app: groups.map((group) => appOf(group, names.get(group)!, ips)),
    part: groups.flatMap((group) => group.units.map((unit) => partOf(unit, group.id))),
    update: groups.flatMap((group) =>
      group.units.filter(({ seen }) => old.has(seen.Id)).map((unit) => updateOf(unit, group, names.get(group)!)),
    ),
  };
}

export async function collectUsage(lab: NasLab) {
  const { units, groups } = await read(lab);
  if (await seenElsewhere(lab, units)) return { app: [], part: [] };
  await measure(
    lab,
    units.filter(({ seen }) => seen.State === 'running').map(({ seen }) => seen.Id),
  );
  const used = (list: Unit[]) => list.flatMap(({ seen }) => usage.get(seen.Id) ?? []);
  const sum = (list: Unit[]) => ({
    cpu: used(list).reduce((all, { cpu }) => all + cpu, 0),
    memory: used(list).reduce((all, { memory = 0 }) => all + memory, 0),
  });
  return {
    app: groups
      .filter(({ units: own }) => used(own).length > 0)
      .map((group) => ({ id: group.id, ...sum(group.units) })),
    part: units.filter((unit) => used([unit]).length > 0).map((unit) => ({ id: unit.id, ...sum([unit]) })),
  } as { app: App[]; part: Part[] };
}

type Target = Pick<Item, 'id' | 'kind'>;

async function unitsOf(lab: NasLab, { id, kind }: Target): Promise<Unit[]> {
  const { units, groups } = await read(lab);
  const found =
    kind === 'app' ? (groups.find((group) => group.id === id)?.units ?? []) : units.filter((unit) => unit.id === id);
  if (found.length === 0) throw new Error('This container no longer exists');
  return startOrder(found);
}

const isOn = ({ seen }: Unit) => seen.State === 'running' || seen.State === 'restarting';
const mutation = (name: string) => `mutation ($id: PrefixedID!) { docker { ${name}(id: $id) { id } } }`;

async function restart(lab: NasLab, id: string) {
  await change(lab, mutation('restart'), { id }).catch(async (error: unknown) => {
    if (!isTooOld(error)) throw error;
    await change(lab, mutation('stop'), { id });
    await change(lab, mutation('start'), { id });
  });
}

export async function changeContainers(lab: NasLab, item: Target, way: 'start' | 'stop' | 'restart') {
  const ordered = await unitsOf(lab, item);
  if (way === 'stop' && ordered.some(looksAfter)) throw new Error('Nothing could start this again. Stop it in Unraid');
  const chosen =
    way === 'start' ? ordered.filter((one) => !isOn(one)) : way === 'stop' ? ordered.reverse().filter(isOn) : ordered;
  for (const [index, { name, seen }] of chosen.entries()) {
    lab.step(name, (100 * index) / chosen.length);
    if (way === 'restart') await restart(lab, seen.Id);
    else await change(lab, mutation(seen.State === 'paused' && way === 'start' ? 'unpause' : way), { id: seen.Id });
  }
  lab.refresh('apps');
}

export async function installUpdate(lab: NasLab, item: Pick<Item, 'id'>) {
  if (!item.id.startsWith(UPDATE)) throw new Error('This update is not for a container');
  const { units } = await read(lab);
  const unit = units.find(({ seen }) => seen.Id === item.id.slice(UPDATE.length));
  if (!unit) throw new Error('This container no longer exists');
  lab.step('Installing…');
  await change(lab, mutation('updateContainer'), { id: unit.seen.Id }, '25m');
  lab.refresh('apps');
}

interface Logged {
  docker: {
    logs: { lines: { timestamp: string; message: string }[] };
  };
}
const LOGS = `query ($id: PrefixedID!, $since: DateTime, $tail: Int) {
  docker { logs(id: $id, since: $since, tail: $tail) { lines { timestamp message } } }
}`;

export async function* readLogs(
  lab: NasLab,
  { item, query }: { item: Item; query: LogQuery },
): AsyncGenerator<LogLine> {
  const units = await unitsOf(lab, item);
  const needle = query.search?.toLowerCase();
  const last = new Map<string, string>();
  for (let first = true; first || query.follow; first = false) {
    if (!first) await lab.sleep('3s');
    const found = await Promise.all(
      units.map(async ({ name, seen: { Id: id } }) => {
        const shown = last.get(id);
        const since = shown ?? (query.since ? new Date(query.since).toISOString() : undefined);
        const { docker } = (await change(lab, LOGS, {
          id,
          tail: query.lines ?? 200,
          ...(since ? { since } : {}),
        }).catch((error: unknown) => {
          throw isTooOld(error) ? new Error('Logs need version 4.31 of the Unraid API or newer') : error;
        })) as Logged;
        const lines = docker.logs.lines.filter(({ timestamp }) => !shown || timestamp > shown);
        const end = lines.at(-1);
        if (end) last.set(id, end.timestamp);
        return lines.map(({ timestamp, message }) => ({
          text: message.trimEnd(),
          time: Date.parse(timestamp),
          ...(units.length > 1 ? { from: name } : {}),
        }));
      }),
    );
    for (const line of found.flat().sort((a, b) => a.time - b.time))
      if (!needle || line.text.toLowerCase().includes(needle)) yield line;
  }
}
