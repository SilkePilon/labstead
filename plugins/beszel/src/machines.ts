import type { Draft, Item, machine } from '@labstead/sdk';
import { type Any, DAY, HOUR, MINUTE, pageAt, sumOf, timeOf } from '../../_media/api.ts';
import { type Details, type Measurement, quoted, readRecords, type Stats, type System, stamp } from './api.ts';

type Machine = Draft<typeof machine>;
type Measured = Pick<
  Machine,
  | 'cpu'
  | 'load'
  | 'memoryUsed'
  | 'memorySize'
  | 'swapUsed'
  | 'swapSize'
  | 'diskUsed'
  | 'diskSize'
  | 'download'
  | 'upload'
  | 'temperature'
  | 'gpu'
  | 'fan'
>;

const GIB = 2 ** 30;
const FRESH = 3 * MINUTE;
const DETAILS_AGE = 30 * MINUTE;
const processor = /^(coretemp|k10temp|zenpower|cpu|tctl|tdie|package|soc|scpi_sensors|acpitz)/i;
const madeUpName = /^[0-9a-f]{12}$/;
const containerNetwork = /^(127\.|172\.(1[6-9]|2\d|3[01])\.)/;
const ipv4 = /^\d+\.\d+\.\d+\.\d+$/;
const states = { up: 'online', down: 'offline', paused: 'stopped', pending: 'starting' } as const;
const archs: Record<string, Machine['arch']> = {
  x86_64: 'amd64',
  amd64: 'amd64',
  aarch64: 'arm64',
  arm64: 'arm64',
  armv7l: 'arm',
  armv6l: 'arm',
  arm: 'arm',
};

let known: { at: number; count: number; details: Map<string, Details> } | undefined;

const highest = (values: (number | undefined)[]) => {
  const real = values.filter((value) => value !== undefined && value > 0) as number[];
  return real.length > 0 ? Math.max(...real) : undefined;
};
const inGib = (value: number | undefined) => (value === undefined ? undefined : value * GIB);

export function measure(stats: Stats): Measured {
  const { cpu, la, mem, swap, efs = {}, t: heat = {}, f: fans = {}, g: cards = {}, b: speed } = stats;
  const others = Object.values(efs);
  const swapSize = swap?.[0] ?? inGib(stats.s);
  return {
    cpu,
    load: la?.[0],
    memorySize: mem?.[0] ?? inGib(stats.m),
    memoryUsed: mem?.[1] ?? inGib(stats.mu),
    ...(swapSize && { swapSize, swapUsed: swap?.[1] ?? inGib(stats.su) ?? 0 }),
    diskSize: stats.d ? GIB * (stats.d + sumOf(others.map(({ d }) => d))) : undefined,
    diskUsed: stats.d ? GIB * ((stats.du ?? 0) + sumOf(others.map(({ du }) => du))) : undefined,
    upload: speed?.[0],
    download: speed?.[1],
    temperature: highest(
      Object.entries(heat)
        .filter(([name]) => processor.test(name))
        .map(([, value]) => value),
    ),
    gpu: Object.keys(cards).length > 0 ? Math.max(...Object.values(cards).map(({ u = 0 }) => u)) : undefined,
    fan: highest(Object.values(fans)),
  };
}

async function readDetails(lab: Any, count: number): Promise<Map<string, Details>> {
  if (known && known.count === count && Date.now() - known.at < DETAILS_AGE) return known.details;
  const list = await readRecords<Details>(lab, 'system_details');
  known = { at: Date.now(), count, details: new Map(list.map((one) => [one.system, one])) };
  return known.details;
}

export const readSystems = (lab: Any) => readRecords<System>(lab, 'systems');

export const ipOf = ({ host }: Pick<System, 'host'>) =>
  host && ipv4.test(host) && !containerNetwork.test(host) ? host : undefined;

function systemOf(name: string | undefined): Pick<Machine, 'os' | 'osVersion'> {
  if (!name || /containerized/.test(name)) return {};
  const [, os, version] = /^(.*?)(?: GNU\/Linux| Linux)?(?: v?(\d[\w.]*).*)?$/.exec(name) ?? [];
  return { os: os || undefined, osVersion: version };
}

export async function collectMachines(lab: Any): Promise<{ machine: Machine[] }> {
  const systems = await readSystems(lab);
  const [details, recent] = await Promise.all([
    readDetails(lab, systems.length),
    readRecords<Measurement>(lab, 'system_stats', {
      sort: '-created',
      filter: `type="1m" && created>"${stamp(Date.now() - FRESH)}"`,
      fields: 'system,created,stats',
    }),
  ]);
  const latest = new Map<string, Measurement>();
  for (const one of recent) if (!latest.has(one.system)) latest.set(one.system, one);
  return {
    machine: systems.map((system) => {
      const { id, name, status, info = {} } = system;
      const about = details.get(id);
      const now = status === 'up' ? latest.get(id) : undefined;
      const hostname = about?.hostname ?? info.h;
      const ip = ipOf(system);
      const at = timeOf(now?.created.replace(' ', 'T'));
      return {
        id,
        name,
        state: states[status] ?? 'offline',
        type: 'physical' as const,
        link: pageAt(lab, `/system/${encodeURIComponent(id)}`),
        hostnames: [...new Set([hostname, name])].filter(
          (one): one is string => Boolean(one) && !madeUpName.test(one!),
        ),
        ips: ip ? [ip] : undefined,
        threads: about?.threads || info.t,
        memorySize: about?.memory,
        chip: about?.cpu || info.m || undefined,
        arch: archs[about?.arch ?? ''],
        kernel: about?.kernel || info.k || undefined,
        ...systemOf(about?.os_name),
        ...(at !== undefined && info.u && { bootedAt: at - info.u * 1000 }),
        ...(now && { ...measure(now.stats), perThread: now.stats.cpus?.map((cpu) => ({ cpu })) }),
      };
    }),
  };
}

const ranges: [covers: number, type: string][] = [
  [HOUR, '1m'],
  [12 * HOUR, '10m'],
  [DAY, '20m'],
  [7 * DAY, '120m'],
  [Number.POSITIVE_INFINITY, '480m'],
];

interface Asked {
  item: Item;
  field: string;
  from: number;
  to: number;
}
export async function readHistory(lab: Any, { item, field, from, to }: Asked): Promise<[number, number][]> {
  const type = ranges.find(([covers]) => Date.now() - from <= covers)![1];
  const list = await readRecords<Measurement>(lab, 'system_stats', {
    sort: 'created',
    filter: `system=${quoted(item.id)} && type="${type}" && created>="${stamp(from)}" && created<="${stamp(to)}"`,
    fields: 'created,stats',
  });
  return list.flatMap(({ created, stats }): [number, number][] => {
    const at = timeOf(created.replace(' ', 'T'));
    const value = (measure(stats) as Record<string, number | undefined>)[field];
    return at === undefined || typeof value !== 'number' ? [] : [[at, value]];
  });
}
