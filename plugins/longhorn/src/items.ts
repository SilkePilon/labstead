import type { Draft, issue, pool, unused, volume } from '@labstead/sdk';
import type { Condition } from '../../kubernetes/src/api/objects.ts';
import type { LonghornDisk, LonghornVolume, Storage } from './objects.ts';

type VolumeDraft = Draft<typeof volume>;
const isOff = (conditions: Condition[], type: string) =>
  conditions.find((one) => one.type === type && one.status === 'False');

function scheduling(message = ''): string {
  if (/insufficient storage|storage .*(insufficient|not enough)|disks are unavailable/i.test(message))
    return 'Not enough space for another copy';
  if (/tags/i.test(message)) return 'No disk has the right tag for another copy';
  if (/node|disk/i.test(message)) return 'No machine left for another copy';
  return 'There is no place for another copy';
}

export function problemOf(one: LonghornVolume): string | undefined {
  const good = one.copies.filter(({ mode }) => mode === 'ok').length;
  const busy = one.copies.filter(({ mode }) => mode === 'rebuilding');
  if (one.robustness === 'faulted') return 'Every copy failed';
  if (one.expansionError) return 'The volume could not be expanded';
  const unplaced = isOff(one.conditions, 'Scheduled');
  if (one.robustness === 'degraded') {
    if (busy.length > 0) {
      const progress = busy.map((copy) => copy.progress).find((value) => value !== undefined);
      return progress === undefined ? 'A copy is rebuilding' : `A copy is rebuilding, ${progress}%`;
    }
    const failed = one.copies
      .filter(({ mode }) => mode === 'failed')
      .map(({ node }) => node)
      .filter(Boolean);
    if (failed.length > 0) return `The copy on ${[...new Set(failed)].join(' and ')} failed`;
    return unplaced ? scheduling(unplaced.message) : `${good} of ${one.wanted} copies`;
  }
  if (one.conditions.some(({ type, status }) => type === 'TooManySnapshots' && status === 'True'))
    return 'Too many snapshots';
  return unplaced ? scheduling(unplaced.message) : undefined;
}

function stateOf(one: LonghornVolume): VolumeDraft['state'] {
  if (one.robustness === 'faulted') return 'failed';
  if (one.robustness !== 'degraded') return 'healthy';
  return one.copies.some(({ mode }) => mode === 'rebuilding') ? 'rebuilding' : 'degraded';
}

const details = (one: LonghornVolume) => {
  const attached = one.state === 'attached';
  return {
    state: stateOf(one),
    copies: one.copies.filter(({ mode }) => mode === 'ok' || (!attached && mode === 'stopped')).length,
    wantedCopies: one.wanted,
    shared: one.shared,
    ...(attached ? { taken: one.actual } : { used: one.actual }),
    problem: problemOf(one),
    cannot: one.robustness === 'degraded' ? [] : ['rebuild'],
  };
};

export const readDetails = ({ volumes }: Storage): VolumeDraft[] =>
  volumes.flatMap((one) => (one.claim ? [{ id: one.claim, ...details(one) } as VolumeDraft] : []));

export const readLoose = ({ volumes }: Storage): VolumeDraft[] =>
  volumes
    .filter(({ claim }) => !claim)
    .map((one) => ({
      id: `longhorn/${one.name}`,
      name: one.name,
      ...details(one),
      used: one.actual,
      size: one.size,
      type: 'volume',
      inUse: one.state === 'attached',
      grows: false,
    }));

export const readUnused = ({ volumes }: Storage): Draft<typeof unused>[] =>
  volumes
    .filter(({ claim, disk, state }) => !claim && !disk && state === 'detached')
    .map((one) => ({
      id: `longhorn/${one.name}`,
      name: one.name,
      type: 'volumes' as const,
      size: one.actual * Math.max(1, one.copies.length),
      reason: 'No app or volume of the cluster belongs to it',
      returns: false,
    }));

function diskProblem(disk: LonghornDisk): string | undefined {
  const ready = isOff(disk.conditions, 'Ready');
  if (ready)
    return ready.reason === 'DiskFilesystemChanged' ? 'Another disk is mounted at this path' : 'Disk not ready';
  const closed = isOff(disk.conditions, 'Schedulable');
  if (closed)
    return closed.reason === 'DiskPressure' ? 'Too little free space for new copies' : 'No new copies can be placed';
  if (disk.evicting) return 'Copies are moving to other disks';
  return disk.open ? undefined : 'Closed for new copies';
}

export const readPools = ({ nodes }: Storage): Draft<typeof pool>[] =>
  nodes.flatMap(({ disks }) =>
    disks
      .filter(({ size }) => size > 0)
      .map((disk) => ({
        id: disk.id,
        name: disks.length > 1 ? `Longhorn on ${disk.node}, ${disk.path}` : `Longhorn on ${disk.node}`,
        machine: disk.node,
        state: isOff(disk.conditions, 'Ready')
          ? ('failed' as const)
          : isOff(disk.conditions, 'Schedulable')
            ? ('degraded' as const)
            : ('healthy' as const),
        used: Math.max(0, disk.size - disk.free),
        size: disk.size,
        layout: 'Longhorn disk',
        problem: diskProblem(disk),
      })),
  );

const lacks: Record<string, string> = {
  RequiredPackages: 'A package that Longhorn needs is missing',
  KernelModulesLoaded: 'A kernel module that Longhorn needs is not loaded',
  NFSClientInstalled: 'The NFS client is missing, shared volumes do not work',
  MountPropagation: 'The machine does not pass on mounts',
  Multipathd: 'Multipathd runs and can block volumes',
};
export const readIssues = ({ nodes }: Storage, since: (id: string) => number): Draft<typeof issue>[] =>
  nodes.flatMap(({ name, conditions }) =>
    conditions
      .filter(({ type, status }) => status === 'False' && type in lacks)
      .map(({ type, message }) => ({
        id: `${name}/${type}`,
        name: `Longhorn on ${name}`,
        machine: name,
        level: type === 'RequiredPackages' || type === 'MountPropagation' ? ('bad' as const) : ('look' as const),
        why: [lacks[type], /missing packages: (.+)/i.exec(message ?? '')?.[1]].filter(Boolean).join(': '),
        since: since(`${name}/${type}`),
      })),
  );
