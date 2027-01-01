import type { Draft } from './kind.ts';
import type { app, disk, machine, part, platform, powerMeter, route, ups } from './kinds/index.ts';

export type Point = readonly [time: number, value: number];

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const YEAR = 365 * DAY;
const MIB = 1024 ** 2;
const GIB = 1024 ** 3;

const known = (points: readonly Point[]) => points.filter(([, value]) => Number.isFinite(value));
const rise = (before: number, after: number) => (after >= before ? after - before : after);

export const share = (used: number | undefined, size: number | undefined) =>
  used === undefined || !size || size < 0 ? undefined : (used / size) * 100;

export const warningTime = (limit: number, from: number | undefined, until: number) =>
  from === undefined || from >= until ? limit : Math.min(limit, (until - from) / 4);

export const average = (points: readonly Point[]) => {
  const list = known(points);
  return list.length ? list.reduce((sum, [, value]) => sum + value, 0) / list.length : undefined;
};

export const increase = (points: readonly Point[]) => {
  const list = known(points);
  return list.reduce((sum, [, value], i) => (i ? sum + rise(list[i - 1]![1], value) : 0), 0);
};

export const increasePer = (points: readonly Point[], from: number, step: number, count: number) => {
  const buckets: (number | null)[] = Array(count).fill(null);
  const list = known(points);
  for (let i = 1; i < list.length; i++) {
    const [time, value] = list[i]!;
    const at = Math.floor((time - from) / step);
    if (at >= 0 && at < count) buckets[at] = (buckets[at] ?? 0) + rise(list[i - 1]![1], value);
  }
  return buckets;
};

export const slope = (points: readonly Point[]) => {
  const list = known(points);
  if (list.length < 2) return undefined;
  const start = list[0]![0];
  const middleTime = list.reduce((sum, [time]) => sum + time - start, 0) / list.length;
  const middleValue = list.reduce((sum, [, value]) => sum + value, 0) / list.length;
  let both = 0;
  let spread = 0;
  for (const [time, value] of list) {
    const off = time - start - middleTime;
    both += off * (value - middleValue);
    spread += off * off;
  }
  return spread ? both / spread : undefined;
};

const spanOf = (list: readonly Point[]) => (list.length ? list[list.length - 1]![0] - list[0]![0] : 0);

export interface Growth {
  perDay: number;
  fullIn?: number;
}
export const growth = (
  points: readonly Point[],
  size?: number,
  { least = DAY, most = 5 * YEAR }: { least?: number; most?: number } = {},
): Growth | undefined => {
  const list = known(points);
  const perMs = spanOf(list) >= least ? slope(list) : undefined;
  if (perMs === undefined) return undefined;
  const perDay = perMs * DAY;
  if (size === undefined) return { perDay };
  const left = size - list[list.length - 1]![1];
  if (left <= 0) return { perDay, fullIn: 0 };
  const fullIn = perMs > 0 ? left / perMs : Number.POSITIVE_INFINITY;
  return fullIn <= most ? { perDay, fullIn } : { perDay };
};

export const emptyIn = (
  points: readonly Point[],
  { least = 90 * DAY, most = 20 * YEAR }: { least?: number; most?: number } = {},
) => {
  const list = known(points);
  const perMs = spanOf(list) >= least ? slope(list) : undefined;
  if (perMs === undefined || perMs >= 0) return undefined;
  const time = Math.max(0, list[list.length - 1]![1]) / -perMs;
  return time <= most ? time : undefined;
};

const LEAST_RUNTIME = 30 * DAY;
export const lifeEnd = (
  { lifeLeft, runtime }: Pick<Draft<typeof disk>, 'lifeLeft' | 'runtime'>,
  points: readonly Point[] = [],
) => {
  if (lifeLeft === undefined) return undefined;
  const measured = emptyIn(points, { most: 100 * YEAR });
  if (measured !== undefined) return measured;
  return runtime !== undefined && runtime >= LEAST_RUNTIME && lifeLeft < 100
    ? (runtime * lifeLeft) / (100 - lifeLeft)
    : undefined;
};
export const nextSize = (size: number, used = 0) => {
  const wanted = Math.max(size * 1.5, used / 0.6);
  const step = wanted < 10e9 ? 1e9 : wanted < 100e9 ? 10e9 : wanted < 1e12 ? 50e9 : 500e9;
  return Math.ceil(wanted / step - 1e-9) * step;
};

export const quietestHour = (
  points: readonly Point[],
  hourOf: (time: number) => number = (time) => Math.floor(time / HOUR) % 24,
) => {
  const list = known(points);
  if (list.length < 2) return undefined;
  const from = Math.floor(list[0]![0] / HOUR) * HOUR;
  const count = Math.floor((list[list.length - 1]![0] - from) / HOUR) + 1;
  const hours = Array.from({ length: 24 }, () => ({ sum: 0, seen: 0 }));
  increasePer(list, from, HOUR, count).forEach((value, i) => {
    const hour = hours[hourOf(from + i * HOUR)];
    if (value === null || !hour) return;
    hour.sum += value;
    hour.seen += 1;
  });
  const perHour = hours.map(({ sum, seen }) => (seen ? sum / seen : null));
  const quiet = perHour.reduce<number | undefined>(
    (best, value, hour) => (value !== null && (best === undefined || value < perHour[best]!) ? hour : best),
    undefined,
  );
  return quiet === undefined ? undefined : { hour: quiet, perHour };
};

export const stillSeen = <I extends { lost?: number }>(items: readonly I[]) =>
  items.filter(({ lost }) => lost === undefined);

type Machine = Draft<typeof machine>;
type Placed = Pick<Machine, 'id' | 'host'>;

const hostsOf = (machines: readonly Placed[]) => {
  const byId = new Map(machines.map((m) => [m.id, m]));
  return (from: Placed) => {
    const hosts: string[] = [];
    for (let next = byId.get(from.host ?? ''); next; next = byId.get(next.host ?? '')) {
      if (next.id === from.id || hosts.includes(next.id)) return [];
      hosts.push(next.id);
    }
    return hosts;
  };
};

export const outermost = <M extends Placed>(machines: readonly M[]) => {
  const hosts = hostsOf(machines);
  return machines.filter((m) => !hosts(m).length);
};

type Counted = Pick<
  Machine,
  'id' | 'host' | 'state' | 'cpu' | 'threads' | 'memoryUsed' | 'memorySize' | 'diskUsed' | 'diskSize'
> & { lost?: number };
export const labTotals = (machines: readonly Counted[]) => {
  const list = outermost(stillSeen(machines).filter((m) => m.state === 'online'));
  const busy = list.filter((m) => m.cpu !== undefined);
  const threads = busy.reduce((sum, m) => sum + (m.threads ?? 1), 0);
  const filled = list.filter((m) => m.memoryUsed !== undefined && m.memorySize !== undefined);
  const disks = list.filter((m) => m.diskUsed !== undefined && m.diskSize !== undefined);
  return {
    machines: list.length,
    threads: list.reduce((sum, m) => sum + (m.threads ?? 0), 0),
    cpu: threads ? busy.reduce((sum, m) => sum + m.cpu! * (m.threads ?? 1), 0) / threads : undefined,
    memoryUsed: filled.reduce((sum, m) => sum + m.memoryUsed!, 0),
    memorySize: filled.reduce((sum, m) => sum + m.memorySize!, 0),
    diskUsed: disks.reduce((sum, m) => sum + m.diskUsed!, 0),
    diskSize: disks.reduce((sum, m) => sum + m.diskSize!, 0),
  };
};

const worstOf =
  <T extends string>(order: readonly T[]) =>
  (list: readonly T[]) =>
    order.find((one) => list.includes(one));

export const worstTone = worstOf(['bad', 'look', 'busy', 'ok', 'off'] as const);
export const worstAppState = worstOf<Draft<typeof app>['state']>(['down', 'starting', 'running', 'stopped']);

export const exposure = (routes: readonly Pick<Draft<typeof route>, 'state' | 'reach'>[]) => {
  const known = routes.filter(({ state }) => state !== 'stopped').map(({ reach }) => reach);
  if (known.includes('public')) return 'public';
  return known.includes(undefined) ? undefined : known.includes('private') ? 'private' : known[0];
};

type Part = Draft<typeof part>;
type Needy = Pick<Part, 'archs' | 'devices' | 'memory' | 'memoryLimit' | 'memoryReserved'>;
type Host = Pick<Machine, 'id' | 'state' | 'arch' | 'plugged' | 'memoryUsed' | 'memorySize' | 'takesApps'> & {
  lost?: number;
};

export const memoryNeed = (p: Pick<Needy, 'memory' | 'memoryLimit' | 'memoryReserved'>) =>
  p.memoryReserved || p.memoryLimit || p.memory || 0;
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);
const archOf = (name: string) => name.replace(/^linux\//, '').replace(/\/.*/, '');

export type Obstacle = 'offline' | 'paused' | 'arch' | 'device' | 'memory';
export const obstacle = (parts: readonly Needy[], target: Host, current?: Host): Obstacle | undefined => {
  if (target.id === current?.id) return undefined;
  if (target.state !== 'online' || target.lost !== undefined) return 'offline';
  if (target.takesApps === false) return 'paused';
  const { arch } = target;
  if (arch && arch !== 'other' && parts.some((p) => p.archs?.length && !p.archs.some((a) => archOf(a) === arch)))
    return 'arch';
  const needed = parts.flatMap((p) => p.devices ?? []);
  const plugged = current?.plugged?.filter((d) => d.path !== undefined && needed.includes(d.path)) ?? [];
  const here = target.plugged ?? [];
  if (plugged.some((d) => !here.some((h) => (d.id !== undefined && h.id === d.id) || h.path === d.path)))
    return 'device';
  if (target.memoryUsed === undefined || target.memorySize === undefined) return undefined;
  return sum(parts.map(memoryNeed)) > target.memorySize - target.memoryUsed ? 'memory' : undefined;
};

type Living = Host & Pick<Machine, 'host' | 'platform' | 'role'>;
type Running = Needy & Pick<Part, 'id' | 'app' | 'machine' | 'state' | 'image' | 'everywhere'>;
export interface Failover {
  moves: { part: string; to: string }[];
  lost: string[];
  kept: string[];
  memory: Record<string, number>;
}
const leads = ({ role }: Pick<Machine, 'role'>) => /^control.?plane/i.test(role ?? '');
export const failover = (
  gone: string | readonly string[],
  {
    machines,
    parts,
    platforms,
  }: {
    machines: readonly Living[];
    parts: readonly Running[];
    platforms: readonly Pick<Draft<typeof platform>, 'id' | 'shared'>[];
  },
): Failover => {
  const hosts = hostsOf(machines);
  const fallen = new Set(typeof gone === 'string' ? [gone] : gone);
  const dead = new Set(
    machines.filter((m) => fallen.has(m.id) || hosts(m).some((host) => fallen.has(host))).map((m) => m.id),
  );
  const left = machines.filter((m) => !dead.has(m.id) && m.state === 'online' && m.lost === undefined);
  const leaderless = (platform: string) => {
    const leaders = machines.filter((m) => m.platform === platform && leads(m));
    return leaders.length > 0 && left.filter((m) => leaders.includes(m)).length <= leaders.length / 2;
  };
  const shared = new Set(platforms.filter((p) => p.shared && !leaderless(p.id)).map((p) => p.id));
  const used = new Map(left.map((m) => [m.id, m.memoryUsed]));
  const hit = parts.filter((p) => p.machine && dead.has(p.machine) && !p.everywhere && p.state !== 'stopped');
  const copied = (p: Running) =>
    p.app !== undefined &&
    p.image !== undefined &&
    parts.some((o) => o.app === p.app && o.image === p.image && o.state === 'running' && used.has(o.machine ?? ''));
  const result: Failover = { moves: [], lost: [], kept: [], memory: {} };
  const need = (p: Running) => p.memory || memoryNeed(p);
  for (const p of [...hit].sort((a, b) => need(b) - need(a))) {
    if (copied(p)) {
      result.kept.push(p.id);
      continue;
    }
    const from = machines.find((m) => m.id === p.machine)!;
    const room = (m: Living) => share((used.get(m.id) ?? 0) + need(p), m.memorySize) ?? Number.POSITIVE_INFINITY;
    const open = left.filter(
      (m) =>
        m.platform !== undefined &&
        m.platform === from.platform &&
        shared.has(m.platform) &&
        !obstacle([p], { ...m, memoryUsed: used.get(m.id) }, from),
    );
    const to = open.reduce<Living | undefined>((best, m) => (!best || room(m) < room(best) ? m : best), undefined);
    if (!to) {
      result.lost.push(p.id);
      continue;
    }
    used.set(to.id, (used.get(to.id) ?? 0) + need(p));
    result.moves.push({ part: p.id, to: to.id });
  }
  for (const m of left) {
    const now = share(used.get(m.id), m.memorySize);
    if (now !== undefined) result.memory[m.id] = now;
  }
  return result;
};

const MOST_PAIRS = 12;
export const tolerated = (home: Parameters<typeof failover>[1]): number => {
  const shared = new Set(home.platforms.filter((p) => p.shared).map((p) => p.id));
  const ids = home.machines.filter((m) => m.platform !== undefined && shared.has(m.platform)).map((m) => m.id);
  const fine = (gone: string[]) => !failover(gone, home).lost.length;
  if (ids.length < 2 || !ids.every((id) => fine([id]))) return 0;
  if (ids.length < 3 || ids.length > MOST_PAIRS) return 1;
  return ids.every((a, i) => ids.slice(i + 1).every((b) => fine([a, b]))) ? 2 : 1;
};

export const memoryStep = (bytes: number) => (bytes < GIB ? 64 : bytes < 4 * GIB ? 256 : 512) * MIB;
export const roundMemory = (bytes: number) => {
  const step = memoryStep(bytes);
  return Math.max(64 * MIB, Math.ceil(bytes / step) * step);
};
export const recommendedMemory = (peak: number) => roundMemory(peak * 1.25);

type Meter = Pick<Draft<typeof powerMeter>, 'id' | 'power' | 'measures' | 'within' | 'machine'>;
type Driven = Placed & Pick<Machine, 'power'>;
export interface PowerSource {
  kind: 'powerMeter' | 'machine' | 'ups';
  id: string;
  power: number;
}
const highest = <M extends Meter>(meters: readonly M[]) => {
  const ids = new Set(meters.map((m) => m.id));
  return meters.filter((m) => m.within === undefined || m.within === m.id || !ids.has(m.within));
};
const unmetered = <M extends Driven>(meters: readonly Meter[], machines: readonly M[]) => {
  const named = new Set(meters.map((m) => m.machine));
  return outermost(machines).filter((m) => m.power !== undefined && !named.has(m.id));
};
export const powerSources = (
  meters: readonly Meter[],
  machines: readonly Driven[] = [],
  upses: readonly Pick<Draft<typeof ups>, 'id' | 'power'>[] = [],
): PowerSource[] => {
  const top = highest(meters);
  const total = top.filter((m) => m.measures === 'total');
  const metered = (total.length ? total : top).map(({ id, power }): PowerSource => ({ kind: 'powerMeter', id, power }));
  if (total.length || top.some((m) => m.measures === 'machine' && m.machine === undefined)) return metered;
  const own = unmetered(meters, machines).map(({ id, power }): PowerSource => ({ kind: 'machine', id, power: power! }));
  if (metered.length || own.length) return [...metered, ...own];
  return upses.flatMap(({ id, power }) => (power === undefined ? [] : [{ kind: 'ups' as const, id, power }]));
};
export const powerTotal = (...from: Parameters<typeof powerSources>) => {
  const list = powerSources(...from);
  return list.length ? sum(list.map((one) => one.power)) : undefined;
};

export interface PowerPart {
  kind: PowerSource['kind'] | 'rest';
  id: string;
  name: string;
  power: number;
  group: 'machine' | 'storage' | 'network' | 'other';
}
export const powerParts = (
  meters: readonly (Meter & { name: string })[],
  machines: readonly (Driven & Pick<Machine, 'name' | 'shape'>)[] = [],
): PowerPart[] => {
  const byId = new Map(machines.map((m) => [m.id, m]));
  const groupOf = (id: string | undefined) => (byId.get(id ?? '')?.shape === 'nas' ? 'storage' : 'machine');
  const own = unmetered(meters, machines).map(
    ({ id, name, power }): PowerPart => ({ kind: 'machine', id, name, power: power!, group: groupOf(id) }),
  );
  const seen = new Set<string>();
  const split = (meter: Meter & { name: string }): PowerPart[] => {
    if (seen.has(meter.id)) return [];
    seen.add(meter.id);
    const { id, name, power, measures, machine } = meter;
    const group = measures === 'machine' ? groupOf(machine) : measures === 'total' ? 'other' : measures;
    const inside = meters.filter((m) => m.within === id && m.id !== id).flatMap(split);
    const known = measures === 'total' ? [...inside, ...own] : inside;
    if (!known.length) return [{ kind: 'powerMeter', id, name, power, group }];
    const rest = power - sum(known.map((part) => part.power));
    return rest > Math.max(1, power * 0.02)
      ? [...known, { kind: 'rest', id, name: 'Other', power: rest, group }]
      : known;
  };
  const top = highest(meters);
  const total = top.filter((m) => m.measures === 'total');
  if (total.length) return total.flatMap(split);
  const mixed = top.some((m) => m.measures === 'machine' && m.machine === undefined);
  return [...top.flatMap(split), ...(mixed ? [] : own)];
};

export const energyOf = (watts: readonly Point[], longest = 15 * 60_000) => {
  const list = known(watts);
  let total = 0;
  for (let i = 1; i < list.length; i++) {
    const [time, value] = list[i]!;
    const [before, old] = list[i - 1]!;
    if (time - before <= longest) total += ((value + old) / 2) * (time - before);
  }
  return total / (1000 * HOUR);
};
export const costOf = (kilowattHours: number, price: number) => kilowattHours * price;
export const forecastOf = (soFar: number, from: number, now: number, to: number) =>
  now <= from ? undefined : now >= to ? soFar : (soFar * (to - from)) / (now - from);
