import { type app, type Draft, HttpError, type Item, type LogLine, type LogQuery, part } from '@labstead/sdk';
import { type Any, pageAt, sumOf } from '../../_media/api.ts';
import { groupUnits } from '../../docker/src/apps/group.ts';
import { withTag } from '../../docker/src/apps/image.ts';
import { compose } from '../../docker/src/apps/labels.ts';
import { nameGroups } from '../../docker/src/apps/names.ts';
import { type Condition, joinStates, readState } from '../../docker/src/apps/state.ts';
import { makeUnit, type Unit } from '../../docker/src/apps/unit.ts';
import { toLine } from '../../docker/src/talk/logs.ts';
import { type Details, readRecords, type System } from './api.ts';
import { ipOf, readSystems } from './machines.ts';

interface Container {
  id: string;
  system: string;
  name: string;
  image?: string;
  status?: string;
  health?: number;
  stack?: string;
  ports?: string;
  cpu?: number;
  memory?: number;
}
type App = Draft<typeof app>;
type Part = Draft<typeof part>;

const MIB = 2 ** 20;
const SHORT = 12;
const healths = ['', ' (health: starting)', ' (healthy)', ' (unhealthy)'];
const noPods = new Map<string, string>();

const stateOf = (status: string) => {
  if (/\(Paused\)$/.test(status)) return 'paused';
  if (status === '' || status.startsWith('Up')) return 'running';
  if (status.startsWith('Restarting')) return 'restarting';
  if (status.startsWith('Created')) return 'created';
  return status.startsWith('Dead') ? 'dead' : 'exited';
};

function unitOf({ id, name, image = '', status = '', health = 0, stack, ports = '' }: Container): Unit {
  const service = stack && name.startsWith(`${stack}-`) ? name.slice(stack.length + 1).replace(/-\d+$/, '') : name;
  return makeUnit(
    {
      Id: id,
      Names: [`/${name}`],
      Image: image,
      ImageID: '',
      Created: 0,
      Ports: ports
        .split(',')
        .map((port) => Number(port.trim().split(':').at(-1)))
        .filter((port) => port > 0)
        .map((port) => ({ PrivatePort: port, PublicPort: port, Type: 'tcp' })),
      Labels: stack ? { [compose.project]: stack, [compose.service]: service } : {},
      State: stateOf(status),
      Status: `${status || 'Up'}${healths[health] ?? ''}`,
    },
    undefined,
    noPods,
  );
}

const sum = (values: (number | undefined)[]) => sumOf(values.map((value) => value ?? 0));

async function seenElsewhere(lab: Any): Promise<Set<string>> {
  const parts = await lab.items(part);
  return new Set(
    parts
      .filter(({ from }) => from.some(({ plugin }) => plugin !== 'beszel'))
      .flatMap(({ containerId }) => (containerId ? [containerId.slice(0, SHORT)] : [])),
  );
}

function appsOf(lab: Any, system: System, containers: Container[], threads: number): { app: App[]; part: Part[] } {
  const byId = new Map(containers.map((one) => [one.id, one]));
  const groups = groupUnits(containers.map(unitOf));
  const names = nameGroups(groups);
  const ip = ipOf(system);
  const link = pageAt(lab, `/system/${encodeURIComponent(system.id)}`);
  const parts: Part[] = [];
  const apps = groups.map((group): App => {
    const id = `${system.id}/${group.id}`;
    const own = group.units.map((unit): Part => {
      const { cpu, memory } = byId.get(unit.seen.Id)!;
      const { image, tag } = withTag(unit.image);
      return {
        id: `${system.id}/${unit.seen.Id}`,
        name: unit.name,
        app: id,
        machine: system.id,
        link,
        type: 'container',
        ...readState(unit),
        image,
        version: tag,
        containerId: unit.seen.Id,
        cpu: cpu === undefined || threads === 0 ? undefined : (cpu / 100) * threads,
        memory: memory === undefined ? undefined : memory * MIB,
      };
    });
    parts.push(...own.map(({ detail: _detail, ...rest }: Part & { detail?: string }) => rest));
    const {
      exitCode: _code,
      detail: _detail,
      ...condition
    }: Condition = joinStates(
      readState(group.main),
      group.units
        .filter((unit) => unit !== group.main)
        .map((unit) => ({ name: unit.name, condition: readState(unit) })),
    );
    const { image, tag } = withTag(group.main.image);
    const addresses = ip
      ? group.units.flatMap(({ seen }) => (seen.Ports ?? []).map(({ PublicPort }) => `${ip}:${PublicPort}`))
      : [];
    return {
      id,
      name: names.get(group)!,
      machine: system.id,
      machines: [system.id],
      ...condition,
      logo: group.main.service?.logo,
      image,
      version: /^v?\d/.test(tag) ? tag : undefined,
      cpu: threads === 0 ? undefined : sum(own.map((one) => one.cpu)),
      memory: sum(own.map((one) => one.memory)),
      space: group.space,
      origin: group.main.place.origin,
      addresses: addresses.length > 0 ? addresses : undefined,
    };
  });
  return { app: apps, part: parts };
}

export async function collectContainers(lab: Any): Promise<{ app: App[]; part: Part[] }> {
  const [systems, containers, details, elsewhere] = await Promise.all([
    readSystems(lab),
    readRecords<Container>(lab, 'containers'),
    readRecords<Details>(lab, 'system_details', { fields: 'system,threads' }),
    seenElsewhere(lab),
  ]);
  const threads = new Map(details.map((one) => [one.system, one.threads ?? 0]));
  const found = systems
    .filter(({ status }) => status === 'up')
    .map((system) => {
      const own = containers.filter((one) => one.system === system.id);
      return own.some(({ id }) => elsewhere.has(id.slice(0, SHORT)))
        ? { app: [], part: [] }
        : appsOf(lab, system, own, threads.get(system.id) ?? system.info?.t ?? 0);
    });
  return { app: found.flatMap((one) => one.app), part: found.flatMap((one) => one.part) };
}

export async function* readLogs(lab: Any, { item, query }: { item: Item; query: LogQuery }): AsyncGenerator<LogLine> {
  const [system = '', container = ''] = item.id.split('/');
  const { logs } = await lab
    .get<{ logs: string }>('/api/beszel/containers/logs', { query: { system, container }, timeout: '30s' })
    .catch((error: unknown) => {
      if (error instanceof HttpError && error.status === 404)
        throw new Error('Beszel does not show logs of this container');
      throw error;
    });
  const lines = logs.split('\n').filter(Boolean);
  for (const line of lines.slice(-(query.lines ?? lines.length))) yield toLine(line, undefined);
}
