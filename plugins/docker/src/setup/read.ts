import type { Setup, SetupAnswer, Variable } from '@labstead/sdk';
import { findTarget, type Held } from '../act/find.ts';
import { readPorts } from '../apps/addresses.ts';
import { readSites } from '../apps/labels.ts';
import { keyOf, readEnv, type Unit } from '../apps/unit.ts';
import { isMissing } from '../engine/errors.ts';
import type { AnyLab, ImageDetails } from '../engine/types.ts';
import { soleName } from './interpolate.ts';
import { loadProject, NoFiles, type Project } from './project.ts';
import { findRepo } from './repo.ts';
import { isSecret } from './secrets.ts';
import { definedIn, type Resolved, resolveService } from './service.ts';
import { exposureOf, healthOf, isBuiltHere, restartOf, storageOf } from './words.ts';

export async function imageOf(lab: AnyLab, name: string): Promise<ImageDetails | undefined> {
  try {
    return await lab.get<ImageDetails>(`/images/${name}/json`);
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
}

export interface Composed {
  project: Project;
  service: string;
  resolved: Resolved;
}
export interface Uncomposed {
  reason: string;
}

async function compose(lab: AnyLab, unit: Unit, units: Unit[], shared: boolean): Promise<Composed | Uncomposed> {
  try {
    const project = await loadProject(lab, unit, units, shared);
    const service = keyOf(unit);
    const resolved = resolveService(project, service);
    return resolved ? { project, service, resolved } : { reason: `${service} is not in the Compose file anymore` };
  } catch (error) {
    if (error instanceof NoFiles) return { reason: error.message };
    throw error;
  }
}

const SHARE_MS = 5000;
const loads = new Map<string, { at: number; found: Promise<Composed | Uncomposed> }>();
export const forgetLoads = () => loads.clear();

export const findComposed = (lab: AnyLab, unit: Unit, units: Unit[]) => compose(lab, unit, units, false);

export async function shareComposed(lab: AnyLab, unit: Unit, units: Unit[]): Promise<Composed | Uncomposed> {
  const name = `${lab.connection.id} ${unit.id}`;
  const known = loads.get(name);
  if (known && Date.now() - known.at < SHARE_MS) {
    const found = await known.found.catch(() => undefined);
    if (found) return found;
    lab.signal.throwIfAborted();
  }
  for (const [one, { at }] of loads) if (Date.now() - at > SHARE_MS) loads.delete(one);
  const found = compose(lab, unit, units, true);
  const entry = { at: Date.now(), found };
  loads.set(name, entry);
  found.catch(() => loads.get(name) === entry && loads.delete(name));
  return found;
}
export const isComposed = (found: Composed | Uncomposed): found is Composed => 'project' in found;

const show = (name: string, value: string, source: string): Variable =>
  isSecret(name, value) ? { name, secret: source } : { name, value };

function composedVariables({ project, resolved }: Composed): Variable[] {
  return [...resolved.env].map(([name, { value, from, raw }]) => {
    const variable = soleName(raw);
    const file = variable
      ? project.envFiles.find(({ shared }) => shared)?.path
      : from === 'environment'
        ? undefined
        : from;
    const source = file ? file.slice(file.lastIndexOf('/') + 1) : 'Compose file';
    return show(name, value, variable && variable !== name ? `${variable} in ${source}` : source);
  });
}

export function ownVariables(unit: Unit, image: ImageDetails | undefined): Record<string, string> {
  const given = readEnv(image?.Config?.Env);
  return Object.fromEntries(Object.entries(unit.env).filter(([name, value]) => given[name] !== value));
}

export async function readSetup(lab: AnyLab, { item }: { item: Held }): Promise<SetupAnswer> {
  const { main, view } = await findTarget(lab, item);
  const host = main.details?.HostConfig ?? {};
  const [image, found, place] = await Promise.all([
    imageOf(lab, main.seen.ImageID),
    shareComposed(lab, main, view.units),
    findRepo(lab, main),
  ]);
  const check = healthOf(main.details?.Config.Healthcheck, image?.Config?.Healthcheck);
  const ports = readPorts(main);
  const sites = readSites(main.labels);
  const cpu = host.NanoCpus
    ? host.NanoCpus / 1e9
    : host.CpuQuota && host.CpuQuota > 0
      ? host.CpuQuota / (host.CpuPeriod || 100_000)
      : null;
  const composed = isComposed(found) ? found : undefined;
  const setup: Setup = {
    image: main.image,
    memory: host.Memory || null,
    reserved: host.MemoryReservation || null,
    cpu,
    wait: check ? check.interval * check.retries : null,
    replicas: 1,
    restart: restartOf(host.RestartPolicy?.Name),
    reach: exposureOf(
      ports,
      sites.map(({ host }) => host),
    ),
    storage: storageOf(main),
    variables: composed
      ? composedVariables(composed)
      : Object.entries(ownVariables(main, image)).map(([name, value]) => show(name, value, 'Container')),
  };
  const locks: SetupAnswer['locks'] = {
    replicas: 'A container with a fixed name or port runs once',
    machines: 'Docker runs apps on one machine',
    storage: 'Docker volumes have no size limit',
  };
  if (isBuiltHere(image) || composed?.resolved.body.build) locks.image = 'The image is built on this machine';
  else if (/^sha256:/.test(main.image)) locks.image = 'The name of the image is not known';
  if (check === undefined) locks.wait = 'The image has no health check';
  if (sites.length > 0) locks.reach = 'Set by the reverse proxy';
  else if (host.NetworkMode === 'host') locks.reach = 'Uses the network of the machine';
  else if (!ports.some(({ outside }) => outside)) locks.reach = 'No open ports';
  const source = composed && definedIn(composed.project, composed.service).at(-1);
  const line = source
    ? source.text
        .split('\n')
        .findIndex((text) => new RegExp(`^\\s+["']?${composed.service}["']?:\\s*(#.*)?$`).test(text)) + 1
    : 0;
  const repo = place?.repo;
  return {
    setup,
    locks,
    restarts:
      composed || found === undefined
        ? ['image', 'memory', 'reserved', 'cpu', 'wait', 'restart', 'reach', 'variables']
        : ['image', 'wait', 'reach', 'variables'],
    ...(source ? { file: { path: source.path, ...(repo ? { repo } : {}), ...(line > 0 ? { line } : {}) } } : {}),
  };
}

export async function revealVariable(lab: AnyLab, { item, name }: { item: Held; name: string }): Promise<string> {
  const { main, view } = await findTarget(lab, item);
  const found = await shareComposed(lab, main, view.units);
  const value = (isComposed(found) ? found.resolved.env.get(name)?.value : undefined) ?? main.env[name];
  if (value === undefined) throw new Error(`There is no variable ${name}`);
  return value;
}

export async function listFiles(lab: AnyLab, { item }: { item: Held }) {
  const { main, view } = await findTarget(lab, item);
  const found = await shareComposed(lab, main, view.units);
  if (!isComposed(found)) throw new Error(found.reason);
  const { sources, envFiles } = found.project;
  return [...sources, ...envFiles].map(({ path, text }) => ({ path, text, writes: true }));
}
