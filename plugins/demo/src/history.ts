import {
  answerTime,
  appCpu,
  appMemory,
  appRestarts,
  complaintId,
  complaintsOf,
  databaseLinks,
  databaseQueries,
  databaseSize,
  partCpu,
  partMemory,
  placedParts,
  statValue,
  upShare,
  wasUp,
} from './apps.ts';
import { carbon, detections, renewable, sensorValue } from './house.ts';
import {
  diskHeat,
  diskLife,
  machineCpu,
  machineDisk,
  machineDown,
  machineHeat,
  machineLoad,
  machineMemory,
  machinePower,
  machineUp,
  meterEnergy,
  meterPower,
  poolUsed,
  totalPower,
  upsLoad,
} from './machines.ts';
import { downloadAt } from './media.ts';
import {
  adBlocked,
  adQueries,
  attackCount,
  deviceDown,
  deviceLatency,
  deviceOf,
  deviceQueries,
  deviceUp,
  failedSignIns,
  internetDown,
  internetLatency,
  internetUp,
  listedCount,
  routeErrors,
  routeRequests,
  signInCount,
  testedDown,
  testedUp,
  threats,
  vpnLatency,
} from './network.ts';
import { today } from './noise.ts';
import { sessionRate } from './sessions.ts';
import { folderSize, unusedSize, volumeUsed } from './storage.ts';
import { quotaUsed, siteAnswer, siteErrors, siteOnline, siteVisitors, workflowTotal } from './work.ts';
import type { World } from './world.ts';

type Measure = (time: number) => number | undefined;
type Measures = Record<string, Measure>;

const placed = (world: World, id: string) => placedParts(world).find((one) => one.id === id);
const siteOf = (world: World, id: string) => world.home.sites.find((one) => one.id === id)!;

const kinds: Record<string, (world: World, id: string) => Measures> = {
  machine: (world, id) => {
    const spec = world.machine(id);
    return {
      cpu: (time) => machineCpu(world, spec, time),
      load: (time) => machineLoad(world, spec, time),
      pressure: (time) => Math.max(0, (machineCpu(world, spec, time) - 20) / 6),
      memoryUsed: (time) => machineMemory(world, spec, time),
      diskUsed: (time) => machineDisk(spec, time),
      temperature: (time) => machineHeat(world, spec, time),
      power: (time) => machinePower(world, spec, time),
      download: (time) => machineDown(world, spec, time),
      upload: (time) => machineUp(world, spec, time),
    };
  },
  app: (world, id) => {
    const spec = world.app(id);
    return {
      cpu: (time) => appCpu(world, spec, time),
      memory: (time) => appMemory(world, spec, time),
      restarts: (time) => appRestarts(world, spec, time),
    };
  },
  part: (world, id): Measures => {
    const found = placed(world, id);
    if (!found) return {};
    const { spec, one, of } = found;
    return {
      cpu: (time) => partCpu(world, spec, one, time) / of,
      memory: (time) => partMemory(world, spec, one, time) / of,
    };
  },
  check: (world, id) => {
    const spec = world.app(id);
    return {
      up: (time) => (wasUp(world, spec, time) ? 100 : 0),
      responseTime: (time) => answerTime(world, spec, time),
    };
  },
  database: (_world, id) => ({
    size: (time) => databaseSize(id, time),
    connections: (time) => databaseLinks(id, time),
    queries: (time) => databaseQueries(id, time),
  }),
  stat: (world, id) => {
    const [value] =
      world
        .app(id.split('/')[0]!)
        .stats?.find(([, unit]) => `${id.split('/')[0]}/${unit.replaceAll(' ', '-')}` === id) ?? [];
    return { value: (time) => (value === undefined ? undefined : statValue(id, value, time)) };
  },
  logError: (world, id) => {
    const found = complaintsOf(world).find((one) => complaintId(one) === id);
    return { count: (time) => (found ? today(id, found.perDay, time, 'day', 0.4) : undefined) };
  },
  workflow: (world, id) => ({ total: (time) => workflowTotal(world, id, time) }),
  quota: (_world, id) => ({ used: (time) => quotaUsed(id, time) }),
  disk: (world, id) => ({
    temperature: (time) => diskHeat(world, id, time),
    lifeLeft: (time) => diskLife(world, id, time),
  }),
  pool: (world, id) => ({ used: (time) => poolUsed(world, id, time) }),
  ups: (world) => ({
    load: (time) => upsLoad(world, time),
    power: (time) => totalPower(world, time),
    charge: () => 100,
  }),
  powerMeter: (world, id) => ({
    power: (time) => meterPower(world, id, time),
    energy: (time) => meterEnergy(world, id, time),
  }),
  volume: (world, id) => ({ used: (time) => volumeUsed(world, id, time) }),
  folder: (world, id) => ({ size: (time) => folderSize(world, id, time) }),
  unused: (world, id) => ({ size: (time) => unusedSize(world, id, time) }),
  internet: () => ({
    latency: internetLatency,
    download: internetDown,
    upload: internetUp,
    testDownload: testedDown,
    testUpload: testedUp,
  }),
  route: (world, id) => {
    const spec = world.app(id);
    return {
      requests: (time) => routeRequests(spec, time),
      errors: (time) => routeErrors(spec, time),
      responseTime: (time) => answerTime(world, spec, time),
    };
  },
  stream: (_world, id) => ({ bandwidth: (time) => sessionRate(id, time) }),
  download: (world, id) => ({ speed: (time) => downloadAt(world, id, time) }),
  adblock: (world) => ({ queries: (time) => adQueries(world, time), blocked: (time) => adBlocked(world, time) }),
  device: (world, id) => {
    const spec = deviceOf(world, id);
    return {
      latency: (time) => deviceLatency(world, spec, time),
      download: (time) => deviceDown(world, spec, time),
      upload: (time) => deviceUp(world, spec, time),
      queries: (time) => deviceQueries(spec, time),
      blocked: (time) => Math.round(deviceQueries(spec, time) * 0.17),
    };
  },
  tunnel: () => ({ connections: () => 4 }),
  guard: (world) => ({ alerts: attackCount, listed: listedCount, blocked: () => threats(world).length }),
  signIn: () => ({ signIns: signInCount, failures: failedSignIns, users: () => 6, unsafe: () => 2 }),
  vpn: (world) => ({ latency: (time) => vpnLatency(world, time) }),
  site: (world, id) => {
    const spec = siteOf(world, id);
    return {
      visitors: (time) => siteVisitors(spec, time),
      online: (time) => siteOnline(spec, time),
      views: (time) => Math.round(siteVisitors(spec, time) * 2.6),
      requests: (time) => siteVisitors(spec, time) * 31,
      errors: (time) => siteErrors(spec, time),
      responseTime: (time) => siteAnswer(spec, time),
    };
  },
  sensor: (_world, id) => ({ value: (time) => sensorValue(id, time) }),
  camera: (_world, id) => ({ detections: (time) => detections(id, time) }),
  grid: () => ({ renewable, carbon }),
};

export const historyKinds = Object.keys(kinds);
export const measureOf = (world: World, kind: string, id: string, field: string): Measure | undefined =>
  kinds[kind]?.(world, id)[field];

const PACE = 15_000;
const MOST_POINTS = 5000;
const BATCH = 250;
async function upHistory(
  world: World,
  id: string,
  from: number,
  to: number,
  step: number,
  rest: () => Promise<void>,
): Promise<[number, number][]> {
  const points: [number, number][] = [];
  const spec = world.app(id);
  for (let time = from; time < to; time += Math.max(step, PACE)) {
    points.push([Math.round(time), upShare(world, spec, time, Math.min(to, time + Math.max(step, PACE)))]);
    if (points.length % 10 === 0) await rest();
  }
  return points;
}
export async function readHistory(
  world: World,
  {
    kind,
    id,
    field,
    from,
    to,
    step,
  }: { kind: string; id: string; field: string; from: number; to: number; step: number },
  rest: () => Promise<void>,
): Promise<[number, number][]> {
  const measure = measureOf(world, kind, id, field);
  if (!measure) return [];
  if (kind === 'check' && field === 'up') return upHistory(world, id, from, Math.min(to, world.time), step, rest);
  const until = Math.min(to, world.time);
  const pace = Math.max(step, PACE, (until - from) / MOST_POINTS);
  const points: [number, number][] = [];
  let count = 0;
  for (let time = from; time <= until; time += pace) {
    const value = measure(time);
    if (value !== undefined) points.push([Math.round(time), value]);
    if (++count % BATCH === 0) await rest();
  }
  return points;
}
