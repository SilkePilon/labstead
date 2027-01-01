import type { Draft, disk, issue, job, machine, pool, volume } from '@labstead/sdk';
import { type Pool, some, sum } from './facts.ts';
import type { Reader, Reading } from './reader.ts';

type Drafts<K> = Draft<K>[];

function room({ storage }: Reading): { used: number; size: number } {
  const parts = [...storage.mounts, ...storage.pools.filter(({ apart }) => apart)];
  return { used: sum(parts.map(({ used }) => used ?? 0)), size: sum(parts.map(({ size }) => size ?? 0)) };
}

export function machineOf(id: string, reading: Reading): Partial<Draft<typeof machine>> & { id: string } {
  const { about, live, plugged } = reading;
  const space = room(reading);
  const inside = about.container !== undefined;
  return some({
    id,
    type: inside ? ('container' as const) : about.virtual ? ('virtual' as const) : ('physical' as const),
    shape: about.shape,
    cpu: live.cpu,
    load: live.load,
    pressure: live.pressure,
    threads: about.threads,
    perThread: live.perThread?.map((cpu) => ({ cpu })),
    gpu: live.gpu,
    memoryUsed: live.memoryUsed,
    memorySize: live.memorySize,
    swapUsed: live.swapUsed,
    swapSize: live.swapSize,
    diskUsed: space.size > 0 ? space.used : undefined,
    diskSize: space.size || undefined,
    temperature: inside || about.virtual ? undefined : live.temperature,
    fan: inside ? undefined : live.fan,
    power: inside ? undefined : live.power,
    download: live.download,
    upload: live.upload,
    bootedAt: live.bootedAt,
    rebootNeeded: about.reboot !== undefined,
    rebootReason: about.reboot,
    model: about.model,
    chip: about.chip,
    arch: about.arch as 'amd64',
    os: about.os,
    osVersion: about.osVersion,
    kernel: about.kernel,
    plugged: plugged.length > 0 ? plugged : undefined,
    machineId: about.machineId,
    uuid: about.uuid,
    macs: about.macs,
    hostnames: [about.hostname],
    ips: about.ips,
  });
}

const diskId = (id: string, name: string, serial?: string) => serial ?? `${id}:${name}`;

export function disksOf(id: string, { disks, heat, storage }: Reading, smart: Reader['smart']): Drafts<typeof disk> {
  return disks.map((one) => {
    const told = smart.find(({ disk }) => disk === one.name);
    const warm = heat.get(one.name) ?? heat.get(one.name.replace(/n\d+$/, ''));
    const serial = one.serial ?? told?.serial;
    const held = storage.pools.find(({ disks: members }) => members.includes(one.name));
    const worn = one.worn === undefined ? undefined : one.worn ? ('degraded' as const) : ('healthy' as const);
    const problem = told?.problem ?? (one.worn ? 'The card is nearly worn out' : undefined);
    return some({
      id: diskId(id, one.name, serial),
      name: one.model ?? told?.model ?? one.name,
      machine: id,
      state: told?.state ?? worn,
      type: one.type ?? told?.type,
      size: one.size ?? told?.size,
      lifeLeft: told?.lifeLeft ?? one.lifeLeft,
      written: told?.written,
      temperature: warm ?? told?.temperature,
      runtime: told?.runtime,
      badSectors: told?.badSectors,
      problem,
      model: one.model ?? told?.model,
      path: one.path,
      pool: held ? poolId(id, held) : undefined,
      serial,
    });
  });
}

const poolId = (id: string, { name }: Pool) => `${id}:${name}`;

export function poolsOf(id: string, { storage, disks }: Reading): Drafts<typeof pool> {
  return storage.pools.map(({ disks: members, apart: _apart, ...one }) =>
    some({
      ...one,
      id: poolId(id, one as Pool),
      machine: id,
      size: one.size ?? 0,
      used: one.used ?? 0,
      disks: members.flatMap((name) => {
        const found = disks.find(
          (disk) => disk.name === name || (disk.serial !== undefined && name.endsWith(disk.serial)),
        );
        return found ? diskId(id, found.name, found.serial) : [];
      }),
    }),
  );
}

export function volumesOf(id: string, { storage }: Reading): Drafts<typeof volume> {
  const { mounts, pools } = storage;
  if (mounts.length < 2) return [];
  return mounts.map(({ device, path, used, size, readOnly }) => {
    const held = pools.find(({ name }) => device === `/dev/${name}` || device === name);
    return some({
      id: `${id}:${path}`,
      name: path,
      machine: id,
      state: readOnly ? ('degraded' as const) : ('healthy' as const),
      used,
      size,
      type: 'folder' as const,
      path,
      pool: held ? poolId(id, held) : undefined,
      inUse: true,
      problem: readOnly ? 'Read-only after an error' : undefined,
    });
  });
}

export const jobsOf = (id: string, reader: Reader, all: boolean, now: number): Drafts<typeof job> =>
  reader.jobs(all, now).map(({ key, timer, ...one }) =>
    some({
      ...one,
      id: `${id}:${key}`,
      machine: id,
      cannot: timer ? undefined : ['run', 'stop', 'enable', 'disable'],
    }),
  );

export const issuesOf = (id: string, reader: Reader, now: number): Drafts<typeof issue> =>
  reader.broken().map(({ unit, what, why, since }) => ({
    id: `${id}:${unit}`,
    name: `${unit.replace(/\.service$/, '')} failed`,
    machine: id,
    level: 'look' as const,
    why: what === unit ? why : `${what}. ${why}`,
    since: since ?? now,
  }));
