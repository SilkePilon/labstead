import type { Draft, disk, pool, volume } from '@labstead/sdk';
import type { NasLab } from './options.ts';
import { list, maybe, rpc } from './rpc.ts';
import type { Disk, Filesystem, Raid, Share } from './shapes.ts';

type PoolItem = Draft<typeof pool>;
type DiskItem = Draft<typeof disk>;
type VolumeItem = Draft<typeof volume>;
type State = NonNullable<DiskItem['state']>;

const SYSTEM = 'system';
const MISSING = 3;
const AVAILABLE = 1;

const sizeOf = (value: unknown) => {
  const size = Number(value);
  return size > 0 ? size : undefined;
};
const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
export function usedOf({ size, available, used }: Pick<Filesystem, 'size' | 'available' | 'used'>): number | undefined {
  const [, number, unit = ''] = /^([\d.]+) (\w+)$/.exec(used ?? '') ?? [];
  const power = units.indexOf(unit);
  if (number !== undefined && power >= 0) return Math.round(Number(number) * 1024 ** power);
  const [all, free] = [sizeOf(size), Number(available)];
  return all === undefined || !(free >= 0) ? undefined : Math.max(0, all - free);
}

const bare = (path: string) =>
  path.replace(/^(\/dev\/(?:nvme\d+n\d+|mmcblk\d+))p\d+$/, '$1').replace(/^(\/dev\/[a-z]+)\d+$/, '$1');
const diskId = ({ serialnumber, devicename }: Disk) => serialnumber?.trim() || devicename;

const levels: Record<string, string> = {
  raid0: 'RAID 0',
  raid1: 'Mirror',
  raid4: 'RAID 4',
  raid5: 'RAID 5',
  raid6: 'RAID 6',
  raid10: 'RAID 10',
  linear: 'JBOD',
};

export function raidState({ state, syncaction = '' }: Pick<Raid, 'state' | 'syncaction'>): State {
  if (/fail|inactive|broken/i.test(state)) return 'failed';
  if (/recover|resync|reshape/i.test(`${state} ${syncaction}`)) return 'rebuilding';
  return /degraded/i.test(state) ? 'degraded' : 'healthy';
}
const progressOf = (state: string) => {
  const [, percent] = /([\d.]+)\s*%/.exec(state) ?? [];
  return percent === undefined ? undefined : Number(percent);
};
const isChecking = ({ state, syncaction }: Raid) => /check/i.test(`${state} ${syncaction ?? ''}`);

const diskTypes: [RegExp, DiskItem['type']][] = [
  [/nvme|ssd/i, 'ssd'],
  [/mmcblk/i, 'card'],
  [/usb/i, 'usb'],
];
const assessments: Record<string, [state: State, problem?: string]> = {
  GOOD: ['healthy'],
  BAD_ATTRIBUTE_NOW: ['failed', 'A S.M.A.R.T. value is below its limit'],
  BAD_ATTRIBUTE_IN_THE_PAST: ['degraded', 'A S.M.A.R.T. value was below its limit'],
  BAD_SECTOR: ['degraded', 'Has bad sectors'],
  BAD_SECTOR_MANY: ['failed', 'Has many bad sectors'],
  BAD_STATUS: ['failed', 'S.M.A.R.T. expects this disk to fail'],
};

export function diskItem(one: Disk, owner: string | undefined): DiskItem {
  const [state, problem] = assessments[one.overallstatus || ''] ?? [];
  const words = [one.devicename, one.model, ...(one.devicelinks ?? [])].join(' ');
  const heat = Number.parseFloat(String(one.temperature ?? ''));
  return {
    id: diskId(one),
    name: one.devicename,
    machine: SYSTEM,
    state,
    problem,
    type: diskTypes.find(([pattern]) => pattern.test(words))?.[1],
    size: sizeOf(one.size),
    temperature: heat > 0 ? heat : undefined,
    model: [one.vendor?.trim().replace(/^ATA$/, ''), one.model?.trim()].filter(Boolean).join(' ') || undefined,
    path: one.canonicaldevicefile || `/dev/${one.devicename}`,
    serial: one.serialnumber?.trim() || undefined,
    pool: owner,
    cannot: ['test'],
  };
}

function poolItem(one: Raid, filesystems: Filesystem[], disks: Map<string, string>): PoolItem {
  const state = raidState(one);
  const own = filesystems.filter(({ parentdevicefile, canonicaldevicefile, devicefile }) =>
    [parentdevicefile, canonicaldevicefile, devicefile].includes(one.devicefile),
  );
  const checking = isChecking(one);
  const busy = checking || state === 'rebuilding';
  return {
    id: one.devicefile,
    name: one.name.replace(/^.*:/, '') || one.devicefile.replace(/^\/dev\/(md\/)?/, ''),
    machine: SYSTEM,
    state,
    used: own.reduce((sum, filesystem) => sum + (usedOf(filesystem) ?? 0), 0),
    size: own.reduce((sum, { size }) => sum + (sizeOf(size) ?? 0), 0) || Number(one.size),
    layout: levels[one.level] ?? one.level,
    disks: one.devices.flatMap((path) => disks.get(bare(path)) ?? []),
    progress: busy ? progressOf(one.state) : undefined,
    problem: state === 'degraded' ? `${one.devices.length} of ${one.numdevices} disks` : undefined,
    cannot: checking ? ['check'] : busy || state !== 'healthy' ? ['check', 'stopCheck'] : ['stopCheck'],
  };
}

const named = ({ comment, label, mountpoint, devicefile }: Filesystem) =>
  comment || label || mountpoint?.split('/').at(-1) || devicefile.replace(/^\/dev\//, '');

function volumeItem(one: Filesystem, raids: Raid[]): VolumeItem {
  const raid = raids.find(({ devicefile }) =>
    [one.parentdevicefile, one.canonicaldevicefile, one.devicefile].includes(devicefile),
  );
  const own = raid ? raidState(raid) : 'healthy';
  const missing = one.status === MISSING;
  return {
    id: one.uuid || one.devicefile,
    name: named(one),
    machine: SYSTEM,
    state: missing ? 'failed' : own,
    problem: missing ? 'The disk is missing' : own === 'degraded' ? `RAID ${raid?.name} is degraded` : undefined,
    used: usedOf(one),
    size: sizeOf(one.size),
    type: 'volume',
    path: one.mountpoint || undefined,
    pool: raid?.devicefile,
    cannot: ['expand', 'rebuild', 'remove'],
  };
}

function shareItem(one: Share, filesystems: Filesystem[], raids: Raid[]): VolumeItem {
  const home = filesystems.find(({ mountpoint }) => mountpoint && mountpoint === one.mntent?.dir);
  const missing = home === undefined || home.status === MISSING;
  return {
    id: `share/${one.uuid}`,
    name: one.name,
    machine: SYSTEM,
    state: missing ? 'failed' : 'healthy',
    problem: missing ? 'Its file system is missing' : undefined,
    size: home && sizeOf(home.size),
    type: 'share',
    path: one.absdirpath ?? one.mntent?.dir,
    pool: raids.find(({ devicefile }) => devicefile === one.mntent?.devicefile)?.devicefile,
    cannot: ['expand', 'rebuild', 'remove'],
  };
}

let space: { diskUsed: number; diskSize: number } | undefined;
export const spaceUsed = () => space ?? {};

export async function collectStorage(lab: NasLab) {
  const [filesystems, disks, raids, shares] = await Promise.all([
    list<Filesystem>(lab, 'FileSystemMgmt', 'getList'),
    maybe(list<Disk>(lab, 'Smart', 'getList')),
    maybe(rpc<Raid[]>(lab, 'MdMgmt', 'enumerateDevices')),
    maybe(list<Share>(lab, 'ShareMgmt', 'getList')),
  ]);
  const known = disks ?? [];
  const ids = new Map(
    known.flatMap((one) =>
      [one.canonicaldevicefile, one.devicefile, `/dev/${one.devicename}`, ...(one.devicelinks ?? [])]
        .filter((path) => path !== undefined)
        .map((path) => [path, diskId(one)]),
    ),
  );
  const owners = new Map(
    (raids ?? []).flatMap((raid) => raid.devices.map((path) => [ids.get(bare(path)), raid.devicefile])),
  );
  const mounted = filesystems.filter(({ status }) => status === undefined || status === AVAILABLE);
  const sum = (read: (one: Filesystem) => number | undefined) =>
    mounted.reduce((all, one) => all + (read(one) ?? 0), 0);
  const isFirst = space === undefined;
  const diskSize = sum(({ size }) => sizeOf(size));
  space = diskSize > 0 ? { diskUsed: sum(usedOf), diskSize } : undefined;
  if (isFirst && space) lab.refresh('system');
  return {
    pool: (raids ?? []).map((one) => poolItem(one, filesystems, ids)),
    disk: known.map((one) => diskItem(one, owners.get(diskId(one)))),
    volume: [
      ...filesystems.map((one) => volumeItem(one, raids ?? [])),
      ...(shares ?? []).map((one) => shareItem(one, filesystems, raids ?? [])),
    ],
  };
}

export async function checkRaid(lab: NasLab, devicefile: string, start: boolean) {
  await rpc(lab, 'MdMgmt', 'setSyncAction', { devicefile, action: start ? 'check' : 'idle' });
  lab.refresh('storage');
}
