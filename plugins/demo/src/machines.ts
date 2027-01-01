import type { Draft } from '@labstead/sdk';
import type { disk, machine, platform, pool, powerMeter, ups } from '@labstead/sdk/kinds';
import { type Cycle, lastIndex, momentOf } from './cycles.ts';
import type { DiskSpec, MachineSpec } from './homes/types.ts';
import { level, seedOf } from './noise.ts';
import { streamRate, transcoding } from './sessions.ts';
import { age, DAY, FIRST_DAY, HOUR, MINUTE } from './time.ts';
import { packagesVersion } from './versions.ts';
import { GB, GIB, type World } from './world.ts';

const BOOT = 2 * MINUTE;
const NETWORK_WATTS = 14.2;
const bootCycle = ({ booted }: MachineSpec): Cycle => ({
  every: (booted + 1) * DAY,
  first: FIRST_DAY - booted * DAY + 3 * HOUR,
});
const nextBoot = (spec: MachineSpec, time: number) =>
  momentOf(spec.id, bootCycle(spec), lastIndex(spec.id, bootCycle(spec), time) + 1);

export type MachineState = 'online' | 'starting' | 'stopped';
export function bootOf(world: World, spec: MachineSpec, time = world.time): { at: number; state: MachineState } {
  const off = world.store.get(`off:${spec.id}`);
  if (off && off.at <= time) return { at: off.at, state: 'stopped' };
  const planned = momentOf(spec.id, bootCycle(spec), lastIndex(spec.id, bootCycle(spec), time));
  const mark = world.store.get<number>(`reboot:${spec.id}`);
  const own = mark && mark.at <= time ? mark.at : 0;
  const at = Math.max(planned, own);
  return { at, state: time - at < (at === own ? mark!.value : BOOT) ? 'starting' : 'online' };
}
const on = (world: World, spec: MachineSpec, time: number) => bootOf(world, spec, time).state === 'online';
const hosts = (world: World, spec: MachineSpec) => world.app(world.home.media.server).machines.includes(spec.id);

export const machineCpu = (world: World, spec: MachineSpec, time: number) => {
  if (!on(world, spec, time)) return 0;
  const streams =
    world.apps.some(({ id }) => id === world.home.media.server) && hosts(world, spec) ? transcoding(time) * 9 : 0;
  return Math.min(
    100,
    level(`${spec.id}.cpu`, spec.cpu, time, {
      rhythm: spec.rhythm,
      follows: 0.45,
      sway: 0.28,
      jitter: 0.16,
      bursts: 1.3,
    }) + streams,
  );
};
export const machineMemory = (world: World, spec: MachineSpec, time: number) =>
  on(world, spec, time)
    ? level(`${spec.id}.memory`, spec.memoryUsed, time, { rhythm: spec.rhythm, follows: 0.06, sway: 0.04 }) * GIB
    : 0;
export const machineDisk = (spec: MachineSpec, time: number) =>
  (spec.diskUsed + age(time) * (spec.shape === 'nas' ? 22 : 0.12)) * GB;
export const machineHeat = (world: World, spec: MachineSpec, time: number) =>
  spec.temperature +
  (machineCpu(world, spec, time) - spec.cpu) * 0.45 +
  level(`${spec.id}.room`, 1, time, { rhythm: 'day', follows: 0.8 }) * 1.5 -
  1.5;
export const machinePower = (world: World, spec: MachineSpec, time: number) =>
  on(world, spec, time)
    ? Math.max(spec.watts * 0.6, spec.watts + (machineCpu(world, spec, time) - spec.cpu) * 0.014 * spec.threads)
    : 1;
export const machineDown = (world: World, spec: MachineSpec, time: number) =>
  on(world, spec, time)
    ? level(`${spec.id}.down`, spec.down, time, {
        rhythm: spec.rhythm,
        follows: 0.8,
        sway: 0.6,
        jitter: 0.3,
        bursts: 2,
      }) * 1e6
    : 0;
export const machineUp = (world: World, spec: MachineSpec, time: number) => {
  if (!on(world, spec, time)) return 0;
  const streams = hosts(world, spec) ? streamRate(time) * 125_000 : 0;
  return (
    level(`${spec.id}.up`, spec.up, time, { rhythm: spec.rhythm, follows: 0.8, sway: 0.5, jitter: 0.3, bursts: 1.5 }) *
      1e6 +
    streams
  );
};
export const machineLoad = (world: World, spec: MachineSpec, time: number) =>
  (machineCpu(world, spec, time) / 100) * spec.threads * 1.15;

const osOf = (world: World, spec: MachineSpec) => {
  const packages = world.home.updates.find(
    ({ type, machines: list }) => type === 'packages' && list?.includes(spec.id),
  );
  return (packages && packagesVersion(world, packages.id)) ?? spec.osVersion;
};

export const machines = (world: World): Draft<typeof machine>[] =>
  world.home.machines.map((spec) => {
    const { time } = world;
    const boot = bootOf(world, spec);
    const planned = nextBoot(spec, time);
    const waits = spec.rebootReason !== undefined && planned - time < 14 * DAY && !world.store.has(`reboot:${spec.id}`);
    const cpu = machineCpu(world, spec, time);
    const isOn = boot.state === 'online';
    return {
      id: spec.id,
      name: spec.name,
      logo: spec.shape === 'board' ? 'raspberry-pi' : undefined,
      state: boot.state,
      since: boot.at,
      type: 'physical',
      shape: spec.shape,
      platform: world.home.platform.machines.includes(spec.id) ? world.home.platform.id : undefined,
      role: spec.role,
      cpu: isOn ? cpu : undefined,
      load: isOn ? machineLoad(world, spec, time) : undefined,
      pressure: isOn ? Math.max(0, (cpu - 20) / 6) : undefined,
      threads: spec.threads,
      perThread: isOn
        ? Array.from({ length: spec.threads }, (_, thread) => ({
            cpu: Math.min(100, level(`${spec.id}.thread.${thread}`, cpu, time, { follows: 0, sway: 0.8 })),
          }))
        : undefined,
      gpu: spec.shape === 'mini' && isOn ? (hosts(world, spec) ? transcoding(time) * 26 : 0) : undefined,
      memoryUsed: isOn ? machineMemory(world, spec, time) : undefined,
      memorySize: spec.memory * GIB,
      swapUsed: isOn ? spec.memory * 0.004 * GIB : undefined,
      swapSize: 2 * GIB,
      diskUsed: machineDisk(spec, time),
      diskSize: spec.disk * GB,
      temperature: isOn ? machineHeat(world, spec, time) : undefined,
      fan: spec.shape === 'mini' && isOn ? Math.round(900 + machineHeat(world, spec, time) * 14) : undefined,
      power: machinePower(world, spec, time),
      download: machineDown(world, spec, time),
      upload: machineUp(world, spec, time),
      bootedAt: isOn ? boot.at : undefined,
      rebootNeeded: waits,
      rebootAt: waits ? planned : undefined,
      rebootReason: waits ? spec.rebootReason : undefined,
      takesApps: world.isCluster ? !world.store.has(`closed:${spec.id}`) : undefined,
      model: spec.model,
      chip: spec.chip,
      arch: spec.arch,
      os: spec.os,
      osVersion: osOf(world, spec),
      kernel: spec.kernel,
      plugged: spec.plugged ? [spec.plugged] : undefined,
      machineId: [1, 2, 3, 4]
        .map((salt) => seedOf(`${world.home.id}.${spec.id}.${salt}`).toString(16).padStart(8, '0'))
        .join(''),
      macs: [`02:00:00:00:${world.isCluster ? '01' : '00'}:${spec.ip.split('.').at(-1)!.padStart(2, '0')}`],
      hostnames: [spec.id],
      ips: [spec.ip],
    };
  });

export const platforms = ({ home, time }: World): Draft<typeof platform>[] => [
  {
    id: home.platform.id,
    name: home.platform.name,
    logo: home.platform.logo,
    state: 'online',
    type: home.platform.type,
    version: home.platform.version,
    machines: home.platform.machines,
    shared: home.platform.shared,
  },
  ...(home.pools.some(({ layout }) => layout.startsWith('RAID')) && time > 0
    ? [
        {
          id: 'dsm',
          name: 'Synology DSM',
          logo: 'synology-dsm',
          state: 'online' as const,
          type: 'storage' as const,
          version: '7.3.2',
          machines: ['nas'],
        },
      ]
    : []),
];

const ofDisk = (world: World, id: string): { spec: DiskSpec; owner: MachineSpec } => {
  for (const owner of world.home.machines) for (const spec of owner.disks) if (spec.id === id) return { spec, owner };
  throw new Error(`There is no disk ${id}`);
};
export const diskHeat = (world: World, id: string, time: number) => {
  const { spec, owner } = ofDisk(world, id);
  return level(`${id}.heat`, spec.temperature, time, { rhythm: owner.rhythm, follows: 0.07, sway: 0.03 });
};
export const diskLife = (world: World, id: string, time: number) => {
  const { lifeLeft } = ofDisk(world, id).spec;
  return lifeLeft === undefined ? undefined : Math.max(1, lifeLeft - age(time) * ((100 - lifeLeft) / 1100));
};
export const disks = (world: World): Draft<typeof disk>[] =>
  world.home.machines.flatMap((owner) =>
    owner.disks.map((spec) => ({
      id: spec.id,
      name: spec.name,
      machine: owner.id,
      state: spec.problem ? 'degraded' : 'healthy',
      type: spec.type,
      size: spec.size * GB,
      lifeLeft: diskLife(world, spec.id, world.time),
      written: spec.written === undefined ? undefined : spec.written * 1000 * GB * (1 + age(world.time) / 1100),
      temperature: diskHeat(world, spec.id, world.time),
      runtime: (540 + (seedOf(spec.id) % 300) + age(world.time)) * DAY,
      badSectors: 0,
      problem: spec.problem,
      model: spec.model,
      path: spec.path,
      pool: spec.pool ?? (world.isCluster ? 'longhorn-pool' : undefined),
      serial: `DEMO${seedOf(spec.id).toString(36).toUpperCase()}`,
    })),
  );

export const poolUsed = (world: World, id: string, time: number) => {
  const spec = world.home.pools.find((one) => one.id === id)!;
  return Math.min(spec.size * 0.97, spec.used + age(time) * spec.perDay) * GB;
};
export const pools = (world: World): Draft<typeof pool>[] =>
  world.home.pools.map((spec) => {
    const check = world.store.get<number>(`check:${spec.id}`);
    const busy = check && world.time < check.at + check.value;
    return {
      id: spec.id,
      name: spec.name,
      machine: spec.machine,
      state: 'healthy',
      used: poolUsed(world, spec.id, world.time),
      size: spec.size * GB,
      layout: spec.layout,
      disks: spec.disks,
      progress: busy ? ((world.time - check.at) / check.value) * 100 : undefined,
      checkedAt:
        check && !busy
          ? check.at + check.value
          : FIRST_DAY -
            spec.checked * DAY +
            Math.floor(((world.time - FIRST_DAY) / DAY + spec.checked) / 31) * 31 * DAY,
      errors: 0,
    };
  });

export const totalPower = (world: World, time: number) =>
  world.home.machines.reduce((sum, spec) => sum + machinePower(world, spec, time), NETWORK_WATTS);
export const meterPower = (world: World, id: string, time: number) => {
  if (id === 'total') return totalPower(world, time);
  if (id === 'network') return level('network.power', NETWORK_WATTS, time, { follows: 0.05, sway: 0.04 });
  return machinePower(world, world.machine(id), time);
};
const meanPower = (world: World, id: string) => {
  const list = world.home.machines
    .filter((spec) => id === 'total' || spec.id === id)
    .reduce((sum, { watts }) => sum + watts, 0);
  return list + (id === 'total' || id === 'network' ? NETWORK_WATTS : 0);
};
export const meterEnergy = (world: World, id: string, time: number) =>
  (meanPower(world, id) * (time - FIRST_DAY + 200 * DAY)) / HOUR / 1000;
export const powerMeters = (world: World): Draft<typeof powerMeter>[] => {
  const meter = (id: string, name: string, measures: 'total' | 'machine' | 'storage' | 'network') => ({
    id,
    name,
    machine: measures === 'machine' || measures === 'storage' ? id : undefined,
    power: meterPower(world, id, world.time),
    energy: meterEnergy(world, id, world.time),
    measures,
    within: measures === 'total' ? undefined : 'total',
  });
  return [
    meter('total', 'Lab', 'total'),
    ...world.home.machines.map(({ id, name, shape }) => meter(id, name, shape === 'nas' ? 'storage' : 'machine')),
    meter('network', 'Network', 'network'),
  ];
};

const UPS_WATTS = 390;
export const upsLoad = (world: World, time: number) => (totalPower(world, time) / UPS_WATTS) * 100;
export const upses = (world: World): Draft<typeof ups>[] => {
  const load = upsLoad(world, world.time);
  return [
    {
      id: 'ups',
      name: 'UPS',
      logo: 'apc',
      state: 'online',
      onBattery: false,
      runtime: (52 * 16 * MINUTE) / load,
      charge: 100,
      load,
      power: totalPower(world, world.time),
      input: Math.round(231 + level('ups.input', 1, world.time)),
      model: 'APC Back-UPS 700',
      machines: world.home.machines.map(({ id }) => id),
    },
  ];
};
