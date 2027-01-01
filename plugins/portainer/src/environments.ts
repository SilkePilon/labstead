import { HttpError, part } from '@labstead/sdk';
import { type Any, MINUTE } from '../../_media/api.ts';
import { type Group, groupUnits } from '../../docker/src/apps/group.ts';
import { nameGroups } from '../../docker/src/apps/names.ts';
import { makeUnit, type Unit } from '../../docker/src/apps/unit.ts';
import type { Info, Inspect, Summary } from '../../docker/src/engine/types.ts';

export interface Environment {
  Id: number;
  Name: string;
  Type: number;
  Status: number;
  URL?: string;
  PublicURL?: string;
}
export interface Stack {
  Id: number;
  Name: string;
  Type: number;
  EndpointId: number;
  Status: number;
  Env?: { name: string; value: string }[] | null;
  GitConfig?: { ReferenceName?: string; Authentication?: object | null } | null;
}
export interface Named extends Group {
  name: string;
}
export interface Host {
  environment: Environment;
  isUp: boolean;
  info?: Info;
  units: Unit[];
  groups: Named[];
  stacks: Stack[];
}

const dockerTypes = new Set([1, 2, 4]);
const UP = 1;
const INFO_AGE = 10 * MINUTE;
const AT_ONCE = 4;
const noPods = new Map<string, string>();

const infos = new Map<number, { at: number; info: Info }>();
const ended = new Map<string, { mark: string; details: Inspect }>();

export function inEnvironment(lab: Any, id: number | string): Any {
  const base = `/api/endpoints/${encodeURIComponent(String(id))}/docker`;
  return {
    ...lab,
    get: (path: string, options?: never) => lab.get(base + path, options),
    post: (path: string, json?: unknown, options?: never) => lab.post(base + path, json as never, options),
    fetch: (path: string, options?: never) => lab.fetch(base + path, options),
  } as Any;
}

export const readEnvironments = async (lab: Any): Promise<Environment[]> => {
  const list = await lab.get<Environment[]>('/api/endpoints', { query: { excludeSnapshots: true } });
  if (!Array.isArray(list)) throw new Error('There is no Portainer at this address');
  return list.filter(({ Type }) => dockerTypes.has(Type));
};

export const readStacks = (lab: Any): Promise<Stack[]> =>
  lab.get<Stack[] | null>('/api/stacks').then(
    (stacks) => stacks ?? [],
    (error: unknown) => {
      if (error instanceof HttpError && error.status === 403) return [];
      throw error;
    },
  );

async function readInfo(lab: Any, id: number): Promise<Info> {
  const known = infos.get(id);
  if (known && Date.now() - known.at < INFO_AGE) return known.info;
  const info = await lab.get<Info>('/info');
  infos.set(id, { at: Date.now(), info });
  return info;
}

async function readEnded(lab: Any, list: Summary[]): Promise<Map<string, Inspect>> {
  const found = new Map<string, Inspect>();
  const unknown: Summary[] = [];
  for (const seen of list) {
    if (seen.State === 'running') continue;
    const known = ended.get(seen.Id);
    if (known?.mark === seen.State) found.set(seen.Id, known.details);
    else unknown.push(seen);
  }
  for (let start = 0; start < unknown.length; start += AT_ONCE)
    await Promise.all(
      unknown.slice(start, start + AT_ONCE).map(async ({ Id, State }) => {
        const details = await lab.get<Inspect>(`/containers/${Id}/json`).catch(() => undefined);
        if (!details) return;
        ended.set(Id, { mark: State, details });
        found.set(Id, details);
      }),
    );
  return found;
}

const seenElsewhere = async (lab: Any): Promise<Set<string>> => {
  const parts = await lab.items(part);
  return new Set(
    parts
      .filter(({ from }) => from.some(({ plugin }) => plugin !== 'portainer'))
      .flatMap(({ containerId }) => containerId ?? []),
  );
};

export async function readUnits(lab: Any, id: number): Promise<{ units: Unit[]; groups: Named[] }> {
  const docker = inEnvironment(lab, id);
  const list = (await docker.get<Summary[]>('/containers/json', { query: { all: true } })).filter(
    ({ State }) => State !== 'removing',
  );
  const details = await readEnded(docker, list);
  const units = list.map((seen) => makeUnit(seen, details.get(seen.Id), noPods));
  const groups = groupUnits(units);
  const names = nameGroups(groups);
  return { units, groups: groups.map((group) => ({ ...group, name: names.get(group)! })) };
}

async function readHost(lab: Any, environment: Environment, stacks: Stack[]): Promise<Host> {
  const own = stacks.filter(({ EndpointId }) => EndpointId === environment.Id);
  const gone = { environment, isUp: false, units: [], groups: [], stacks: own };
  if (environment.Status !== UP) return gone;
  try {
    const [info, seen] = await Promise.all([
      readInfo(inEnvironment(lab, environment.Id), environment.Id),
      readUnits(lab, environment.Id),
    ]);
    return { environment, isUp: true, info, ...seen, stacks: own };
  } catch (error) {
    if (error instanceof HttpError && error.status >= 500) return gone;
    throw error;
  }
}

export async function readHosts(lab: Any): Promise<Host[]> {
  const [environments, stacks, elsewhere] = await Promise.all([
    readEnvironments(lab),
    readStacks(lab),
    seenElsewhere(lab),
  ]);
  const hosts: Host[] = [];
  for (let start = 0; start < environments.length; start += AT_ONCE)
    hosts.push(
      ...(await Promise.all(environments.slice(start, start + AT_ONCE).map((one) => readHost(lab, one, stacks)))),
    );
  const running = new Set(hosts.flatMap(({ units }) => units.map(({ seen }) => seen.Id)));
  for (const id of ended.keys()) if (!running.has(id)) ended.delete(id);
  return hosts.filter(({ units }) => !units.some(({ seen }) => elsewhere.has(seen.Id)));
}
