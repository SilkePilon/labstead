import type { Draft } from '@labstead/sdk';
import type { app, check, database, event, logError, part, stat } from '@labstead/sdk/kinds';
import { type Cycle, lastIndex, momentOf, momentsBetween } from './cycles.ts';
import type { AppSpec, PartSpec } from './homes/types.ts';
import { dice, level, seedOf, today } from './noise.ts';
import { transcoding } from './sessions.ts';
import { age, DAY, dayOf, FIRST_DAY, HOUR, MINUTE, SECOND, startOfDay } from './time.ts';
import { fileOf, imageOf, installedAt, partId, repoLink, versionOf } from './versions.ts';
import { GB, MIB, type World } from './world.ts';

export type AppState = 'running' | 'starting' | 'stopped' | 'down';
export interface Condition {
  state: AppState;
  since: number;
  problem?: string;
}
type CrashSpec = NonNullable<PartSpec['crashes']>;

const COMES_BACK = 40 * SECOND;
const INSIDE = 'home.example';

export const partsOf = (spec: AppSpec): PartSpec[] => spec.parts ?? [{ id: spec.id, share: 1 }];
export const hostOf = (world: World, spec: AppSpec) => {
  if (spec.reach === undefined || spec.reach === 'local') return undefined;
  const inside = world.isCluster ? 'cluster.example' : INSIDE;
  const reach = reachOf(world, spec);
  return `${spec.host ?? spec.id}.${reach === 'public' ? 'example.com' : inside}`;
};
export const reachOf = (world: World, spec: AppSpec) =>
  world.store.get<'public' | 'private'>(`reach:${spec.id}`)?.value ?? spec.reach ?? 'local';
export const machinesOf = (world: World, spec: AppSpec): string[] =>
  world.store.get<string[]>(`machines:${spec.id}`)?.value ?? spec.machines;
export const replicasOf = (world: World, spec: AppSpec) =>
  world.store.get<number>(`replicas:${spec.id}`)?.value ?? (spec.parts ? 1 : spec.machines.length);

const memoryMark = (world: World, spec: AppSpec) => world.store.get<number | null>(`memory:${spec.id}`);
export const memoryLimitOf = (world: World, spec: AppSpec): number | undefined => {
  const mark = memoryMark(world, spec);
  return (mark ? mark.value : spec.memoryLimit) ?? undefined;
};
const crashCycle = ({ perDay }: CrashSpec): Cycle => ({
  every: DAY / perDay,
  first: FIRST_DAY - 8 * HOUR,
  jitter: (DAY / perDay) * 0.6,
});
const healedAt = (world: World, spec: AppSpec) => {
  const mark = memoryMark(world, spec);
  return mark && (mark.value === null || mark.value > (spec.memoryLimit ?? 0)) ? mark.at : Number.POSITIVE_INFINITY;
};
export function crashesBetween(world: World, spec: AppSpec, from: number, to: number) {
  return partsOf(spec).flatMap((one) =>
    one.crashes
      ? momentsBetween(one.id, crashCycle(one.crashes), from, Math.min(to, healedAt(world, spec))).map(({ at }) => ({
          at,
          part: one,
          crash: one.crashes!,
        }))
      : [],
  );
}

const outageCycle = ({ every }: NonNullable<AppSpec['outage']>): Cycle => ({
  every: every * HOUR,
  first: FIRST_DAY + 7 * HOUR,
  jitter: 9 * HOUR,
});
export const outagesBetween = (spec: AppSpec, from: number, to: number) =>
  spec.outage
    ? momentsBetween(`${spec.id}.outage`, outageCycle(spec.outage), from, to).map(({ at }) => ({
        at,
        until: at + spec.outage!.minutes * MINUTE,
      }))
    : [];

export const isStopped = (world: World, spec: AppSpec, time: number) => {
  const stopped = world.store.get(`stopped:${spec.id}`);
  return stopped !== undefined && stopped.at <= time;
};
export function conditionOf(world: World, spec: AppSpec, time = world.time): Condition {
  const stopped = world.store.get(`stopped:${spec.id}`);
  if (stopped && stopped.at <= time) return { state: 'stopped', since: stopped.at };
  const starting = world.store.get<number>(`starting:${spec.id}`);
  if (starting && starting.at <= time && time < starting.at + starting.value)
    return { state: 'starting', since: starting.at };
  const rebooting = machinesOf(world, spec)
    .map((id) => world.store.get<number>(`reboot:${id}`))
    .find((mark) => mark && mark.at <= time && time < mark.at + mark.value);
  if (rebooting && !world.isCluster) return { state: 'starting', since: rebooting.at };
  const [outage] = spec.outage ? outagesBetween(spec, time - HOUR, time) : [];
  if (outage && time < outage.until) return { state: 'down', since: outage.at, problem: spec.outage!.reason };
  const restarted = starting ? starting.at + starting.value : 0;
  return {
    state: 'running',
    since: Math.max(installedAt(world, spec, time), outage?.until ?? 0, restarted <= time ? restarted : 0),
  };
}

function ramp(spec: AppSpec, one: PartSpec, world: World, time: number): number {
  const cycle = crashCycle(one.crashes!);
  if (time >= healedAt(world, spec)) return 1;
  const index = lastIndex(one.id, cycle, time);
  const from = momentOf(one.id, cycle, index);
  const part = (time - from) / (momentOf(one.id, cycle, index + 1) - from);
  return 0.72 + 0.55 * part ** 1.6;
}

export function partCpu(world: World, spec: AppSpec, one: PartSpec, time: number): number {
  if (isStopped(world, spec, time)) return 0;
  const shape = { rhythm: spec.rhythm ?? 'day', follows: 0.55, sway: 0.3, jitter: 0.2, bursts: 1.2 } as const;
  const extra = spec.id === world.home.media.server ? transcoding(time) * 0.85 : 0;
  return level(`${world.home.id}.${one.id}.cpu`, spec.cpu * one.share, time, shape) + extra * one.share;
}
export function partMemory(world: World, spec: AppSpec, one: PartSpec, time: number): number {
  if (isStopped(world, spec, time)) return 0;
  const base = level(`${world.home.id}.${one.id}.memory`, spec.memory * one.share, time, {
    rhythm: spec.rhythm ?? 'day',
    follows: 0.08,
    sway: 0.05,
  });
  return (one.crashes ? base * ramp(spec, one, world, time) : base) * MIB;
}
const total = (spec: AppSpec, each: (one: PartSpec) => number) =>
  partsOf(spec).reduce((sum, one) => sum + each(one), 0);
export const appCpu = (world: World, spec: AppSpec, time: number) =>
  total(spec, (one) => partCpu(world, spec, one, time));
export const appMemory = (world: World, spec: AppSpec, time: number) =>
  total(spec, (one) => partMemory(world, spec, one, time));
export const appRestarts = (world: World, spec: AppSpec, time: number) => {
  const from = installedAt(world, spec, time);
  return crashesBetween(world, spec, from, time).length + outagesBetween(spec, from, time).length;
};

const addressesOf = (world: World, spec: AppSpec) =>
  world.isCluster
    ? [`${spec.id}.${spec.space ?? 'default'}.svc.cluster.local:${spec.port}`]
    : [`${world.machine(machinesOf(world, spec)[0]!).ip}:${spec.port}`, `${spec.id}:${spec.port}`];
const linkOf = (world: World, spec: AppSpec) => {
  const host = hostOf(world, spec);
  return host === undefined ? undefined : `https://${host}`;
};

export const apps = (world: World): Draft<typeof app>[] =>
  world.apps.map((spec) => {
    const { time } = world;
    const condition = conditionOf(world, spec);
    const [crash] = crashesBetween(world, spec, time - DAY, time);
    const host = hostOf(world, spec);
    const ready = condition.state === 'running' ? replicasOf(world, spec) : 0;
    return {
      id: spec.id,
      name: spec.name,
      logo: spec.logo,
      link: linkOf(world, spec),
      state: condition.state,
      since: condition.since,
      problem: condition.problem ?? crash?.crash.reason,
      about: spec.about,
      category: spec.category,
      version: versionOf(world, spec),
      image: imageOf(spec.image),
      cpu: appCpu(world, spec, time),
      cpuLimit: world.store.get<number | null>(`cpu:${spec.id}`)?.value ?? spec.cpuLimit,
      memory: appMemory(world, spec, time),
      memoryLimit: bytesOf(memoryLimitOf(world, spec)),
      memoryReserved: bytesOf(spec.memoryReserved),
      restarts: appRestarts(world, spec, time),
      replicas: replicasOf(world, spec),
      ready,
      machines: [...new Set([...machinesOf(world, spec), ...partsOf(spec).flatMap((one) => one.machines ?? [])])],
      platform: world.home.platform.id,
      origin: spec.chart ? 'chart' : world.isCluster ? 'workload' : 'compose',
      chart: spec.chart?.name,
      chartSource: spec.chart?.source,
      chartVersion: spec.chart?.version,
      space: spec.space ?? spec.id,
      file: fileOf(world, spec),
      repo: world.isCluster ? repoLink(world) : undefined,
      repoPath: world.isCluster ? fileOf(world, spec) : undefined,
      gitops: world.isCluster ? spec.id : undefined,
      createdAt: startOfDay(dayOf(FIRST_DAY) - 120 - (seedOf(spec.id) % 400)),
      addresses: addressesOf(world, spec),
      hosts: host === undefined ? undefined : [host],
    };
  });
const bytesOf = (mebibytes: number | undefined) => (mebibytes === undefined ? undefined : mebibytes * MIB);

interface Placed {
  id: string;
  spec: AppSpec;
  one: PartSpec;
  machine: string;
  index: number;
  of: number;
}
export function placedParts(world: World): Placed[] {
  return world.apps.flatMap((spec) =>
    partsOf(spec).flatMap((one) => {
      const places = one.machines ?? machinesOf(world, spec);
      const count = one.everywhere ? places.length : spec.parts ? 1 : Math.max(1, replicasOf(world, spec));
      return Array.from({ length: count }, (_, index): Placed => {
        const name = world.isCluster ? podName(spec, one, index) : one.id;
        return { id: partId(spec, name), spec, one, machine: places[index % places.length]!, index, of: count };
      });
    }),
  );
}
const podName = (spec: AppSpec, one: PartSpec, index: number) => {
  const text = (seed: number, length: number, letters = 'bcdfghjklmnpqrstvwxz2456789') =>
    Array.from({ length }, (_, at) => letters[Math.floor(dice(seed, at + index * 31) * letters.length)]).join('');
  if (one.database) return `${one.id}-0`;
  const own = text(seedOf(one.id), 5);
  return one.everywhere ? `${one.id}-${own}` : `${one.id}-${hashOf(spec)}-${own}`;
};
const hashOf = (spec: AppSpec) =>
  Array.from({ length: 9 }, (_, at) => '456789bcdf'[Math.floor(dice(seedOf(spec.id), at) * 10)]).join('');
const baseImage = (spec: AppSpec, one: PartSpec) => one.image ?? spec.image;

export const parts = (world: World): Draft<typeof part>[] =>
  placedParts(world).map(({ id, spec, one, machine, index, of }) => {
    const condition = conditionOf(world, spec);
    const crashes = crashesBetween(world, spec, installedAt(world, spec), world.time).filter(
      ({ part: crashed }) => crashed.id === one.id,
    );
    const [last] = crashes;
    const back = last !== undefined && world.time - last.at < COMES_BACK;
    const main = partsOf(spec)[0] === one;
    return {
      id,
      name: id.slice(spec.id.length + 1),
      app: spec.id,
      machine,
      state: back && condition.state === 'running' ? 'starting' : condition.state,
      type: world.isCluster ? 'pod' : 'container',
      since: last ? Math.max(last.at, condition.since) : condition.since,
      startedAt: condition.state === 'stopped' ? undefined : Math.max(last?.at ?? 0, condition.since),
      problem: last && world.time - last.at < DAY ? last.crash.reason : condition.problem,
      exitCode: last?.crash.code,
      restarts: crashes.length,
      image: imageOf(baseImage(spec, one)),
      version: one.version ?? versionOf(world, spec),
      digest: `sha256:${[1, 2, 3, 4, 5, 6, 7, 8]
        .map((salt) =>
          seedOf(`${one.id}${versionOf(world, spec)}${salt}`)
            .toString(16)
            .padStart(8, '0'),
        )
        .join('')}`,
      cpu: partCpu(world, spec, one, world.time) / of,
      cpuLimit: main ? spec.cpuLimit : undefined,
      memory: partMemory(world, spec, one, world.time) / of,
      memoryLimit: one.crashes || main ? bytesOf(memoryLimitOf(world, spec)) : undefined,
      memoryReserved: main ? bytesOf(spec.memoryReserved) : undefined,
      platform: world.home.platform.id,
      volumes: main
        ? world.home.volumes.filter(({ apps: users }) => users.includes(spec.id)).map((volume) => volume.id)
        : undefined,
      mounts: main
        ? spec.volumes?.map(({ id: volume, path }) => ({
            inside: path,
            outside: world.home.volumes.find((known) => known.id === volume)?.path ?? `/opt/appdata/${spec.id}`,
            volume: world.home.volumes.some((known) => known.id === volume) ? volume : undefined,
          }))
        : undefined,
      ports:
        main && index === 0
          ? [{ inside: spec.port, outside: world.isCluster ? undefined : spec.port, protocol: 'tcp' as const }]
          : undefined,
      networks: world.isCluster ? undefined : [spec.id === 'caddy' ? 'proxy' : `${spec.id}_default`],
      archs: spec.id === 'immich' && one.crashes ? ['amd64'] : ['amd64', 'arm64'],
      devices: spec.id === 'homeassistant' && !world.isCluster ? ['/dev/ttyUSB0'] : undefined,
      everywhere: one.everywhere,
    };
  });

const QUIET_OUTAGE = 20 * MINUTE;
const wasAway = (spec: AppSpec, time: number) => {
  const cycle = { every: (34 + (seedOf(spec.id) % 41)) * DAY, first: FIRST_DAY - (seedOf(spec.name) % 60) * DAY };
  const [incident] = incidentsBetween(time - 4 * HOUR, time).filter(
    ({ until, name }) => time < until && name !== 'Provider outage',
  );
  const own = momentOf(spec.id, cycle, lastIndex(spec.id, cycle, time));
  return incident !== undefined || time - own < QUIET_OUTAGE;
};
const MOST_STEPS = 288;
export const wasUp = (world: World, spec: AppSpec, time: number) =>
  conditionOf(world, spec, time).state === 'running' && !(time < world.time - DAY && wasAway(spec, time));
export function upShare(world: World, spec: AppSpec, from: number, to: number): number {
  const steps = Math.max(1, Math.min(MOST_STEPS, Math.round((to - from) / (5 * MINUTE))));
  let up = 0;
  for (let i = 0; i < steps; i++) if (wasUp(world, spec, from + ((i + 0.5) * (to - from)) / steps)) up++;
  return (100 * up) / steps;
}
export const checked = (world: World) => world.apps.filter((spec) => spec.answer !== undefined);
export const answerTime = (world: World, spec: AppSpec, time: number) => {
  const { state } = conditionOf(world, spec, time);
  return state === 'running'
    ? level(`${world.home.id}.${spec.id}.answer`, spec.answer ?? 20, time, {
        rhythm: 'visitors',
        follows: 0.2,
        sway: 0.25,
      })
    : undefined;
};
export const checks = (world: World): Draft<typeof check>[] =>
  checked(world).map((spec) => {
    const condition = conditionOf(world, spec);
    const paused = world.store.has(`paused:${spec.id}`);
    return {
      id: spec.id,
      name: spec.name,
      app: spec.id,
      logo: spec.logo,
      state: paused ? 'stopped' : condition.state,
      since: condition.since,
      up: condition.state === 'running' ? 100 : 0,
      responseTime: paused ? undefined : answerTime(world, spec, world.time),
      checkedAt: world.time - (world.time % MINUTE),
      createdAt: startOfDay(dayOf(FIRST_DAY) - 90),
      type: 'http',
      target: linkOf(world, spec) ?? addressesOf(world, spec)[0],
      problem: condition.problem,
    };
  });

export const databasesOf = (world: World) =>
  world.apps.flatMap((spec) =>
    partsOf(spec)
      .filter((one) => one.database)
      .map((one) => ({ spec, one })),
  );
export const databaseSize = (id: string, time: number) => (0.12 + (seedOf(id) % 100) / 40 + age(time) * 0.0008) * GB;
export const databaseLinks = (id: string, time: number) =>
  Math.round(level(`${id}.links`, 6 + (seedOf(id) % 14), time, { follows: 0.4, sway: 0.2 }));
export const databaseQueries = (id: string, time: number) =>
  today(`${id}.queries`, 38_000 + (seedOf(id) % 90_000), time);
export const databases = (world: World): Draft<typeof database>[] =>
  databasesOf(world).map(({ spec, one }) => ({
    id: one.id,
    name: `${one.database} for ${spec.name}`,
    app: spec.id,
    machine: (one.machines ?? machinesOf(world, spec))[0],
    logo: one.database === 'PostgreSQL' ? 'postgresql' : one.database!.toLowerCase(),
    state: conditionOf(world, spec).state === 'stopped' ? 'offline' : 'online',
    engine: one.database,
    version: one.version,
    size: databaseSize(one.id, world.time),
    connections: databaseLinks(one.id, world.time),
    maxConnections: 100,
    queries: databaseQueries(one.id, world.time),
    startedAt: conditionOf(world, spec).since,
  }));

export const statValue = (id: string, base: number, time: number) => {
  if (base < 20) return base;
  const grown = base * (1 + age(time) * 0.0006) + (base > 1000 ? today(`${id}.stat`, base / 2000, time) : 0);
  return Math.round(grown);
};
export const stats = (world: World): Draft<typeof stat>[] =>
  world.apps.flatMap((spec) =>
    (spec.stats ?? []).map(([value, unit], order) => {
      const id = `${spec.id}/${unit.replaceAll(' ', '-')}`;
      return {
        id,
        name: unit.charAt(0).toUpperCase() + unit.slice(1),
        app: spec.id,
        value: statValue(id, value, world.time),
        unit,
        order,
      };
    }),
  );

const incidents = [
  { id: 'power', name: 'Power outage', every: 97, ago: 63, minutes: 80, type: 'outage', level: 'bad' },
  { id: 'provider', name: 'Provider outage', every: 61, ago: 26, minutes: 130, type: 'outage', level: 'bad' },
  {
    id: 'maintenance',
    name: 'Maintenance of storage',
    every: 30,
    ago: 4,
    minutes: 15,
    type: 'maintenance',
    level: 'info',
  },
] as const;
export const incidentsBetween = (from: number, to: number) =>
  incidents.flatMap(({ every, ago, minutes, ...rest }) =>
    momentsBetween(
      rest.id,
      { every: every * DAY, first: FIRST_DAY - ago * DAY + 9 * HOUR, jitter: 5 * HOUR },
      from,
      to,
    ).map(({ at }) => ({ ...rest, at, until: at + minutes * MINUTE })),
  );

export function events(world: World): Draft<typeof event>[] {
  const { time } = world;
  const week = time - 7 * DAY;
  const long = incidentsBetween(time - 90 * DAY, time).map(({ id, name, type, level: grade, at, until }) => ({
    id: `${id}-${at}`,
    name,
    type,
    level: grade,
    at,
    endedAt: until <= time ? until : undefined,
    reason: name,
  }));
  const crashes = world.apps.flatMap((spec) =>
    crashesBetween(world, spec, week, time).map(({ at, part: one, crash }) => ({
      id: `${one.id}-${at}`,
      name: `${spec.name} restarted`,
      app: spec.id,
      type: 'crash' as const,
      level: 'look' as const,
      at,
      reason: crash.reason,
    })),
  );
  const outages = world.apps.flatMap((spec) =>
    outagesBetween(spec, week, time).map(({ at, until }) => ({
      id: `${spec.id}-down-${at}`,
      name: `${spec.name} did not answer`,
      app: spec.id,
      type: 'outage' as const,
      level: 'look' as const,
      at,
      endedAt: until <= time ? until : undefined,
      reason: spec.outage!.reason,
    })),
  );
  const own = world.store
    .list<{ name: string; type: 'restart' | 'start' | 'stop' | 'reboot'; app?: string; machine?: string }>('event:')
    .map(([id, { at, value }]) => ({ id, at, level: 'info' as const, reason: 'Manual', ...value }));
  return [...own, ...crashes, ...outages, ...long].sort((a, b) => b.at - a.at);
}

interface Complaint {
  app: string;
  text: string;
  sample: string;
  perDay: number;
  level: 'warn' | 'error';
}
const complaints: Record<string, Complaint[]> = {
  home: [
    {
      app: 'nextcloud',
      text: 'Slow query on oc_filecache',
      sample: 'Slow query (4812 ms): SELECT * FROM oc_filecache WHERE storage = 3',
      perDay: 27,
      level: 'warn',
    },
    {
      app: 'jellyfin',
      text: 'Hardware transcoding failed',
      sample: 'FFmpeg exited with code 187: Failed to initialise VAAPI connection',
      perDay: 11,
      level: 'error',
    },
    {
      app: 'caddy',
      text: 'Timeout on nextcloud.example.com',
      sample: 'dial tcp nextcloud:80: i/o timeout',
      perDay: 7,
      level: 'error',
    },
    {
      app: 'immich',
      text: 'Machine learning ran out of memory',
      sample: 'Worker was sent SIGKILL! Perhaps out of memory?',
      perDay: 4,
      level: 'error',
    },
  ],
  cluster: [
    {
      app: 'n8n',
      text: 'JavaScript heap out of memory',
      sample: 'FATAL ERROR: Reached heap limit Allocation failed',
      perDay: 3,
      level: 'error',
    },
    {
      app: 'traefik',
      text: 'No available server for service trails',
      sample: 'no available server for service sites-trails-3000@kubernetes',
      perDay: 9,
      level: 'warn',
    },
    {
      app: 'trails',
      text: 'HTTP 500 on POST /api/reviews',
      sample: 'Error: connect ETIMEDOUT at POST /api/reviews',
      perDay: 6,
      level: 'error',
    },
    {
      app: 'longhorn',
      text: 'Copy of volume photos failed',
      sample: 'replica photos-r-5f2c on pi-1 failed: no space left for scheduling',
      perDay: 12,
      level: 'warn',
    },
  ],
};
export const complaintsOf = (world: World) =>
  complaints[world.home.id]!.filter(({ app: id }) => world.apps.some((spec) => spec.id === id));
export const complaintId = ({ app: id, text }: Complaint) => `${id}-${seedOf(text).toString(36)}`;
export const logErrors = (world: World): Draft<typeof logError>[] =>
  complaintsOf(world).map((complaint) => {
    const count = today(complaintId(complaint), complaint.perDay, world.time, 'day', 0.4);
    const since = startOfDay(dayOf(world.time));
    return {
      id: complaintId(complaint),
      name: complaint.text,
      app: complaint.app,
      count,
      level: complaint.level,
      firstAt: since - 3 * DAY,
      lastAt: count > 0 ? since + (world.time - since) * 0.93 : since - 2 * HOUR,
      sample: complaint.sample,
    };
  });
