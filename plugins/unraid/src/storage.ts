import type { Draft, disk, job, pool, volume } from '@labstead/sdk';
import { ask, bareId, change } from './graph.ts';
import type { NasLab } from './options.ts';
import type { Parity, Share, Slot, Storage } from './shapes.ts';

type PoolItem = Draft<typeof pool>;
type DiskItem = Draft<typeof disk>;
type State = NonNullable<DiskItem['state']>;

const SYSTEM = 'system';
export const ARRAY = 'array';
const KB = 1000;
const KIB = 1024;
const MOST_RUNS = 10;
const slot = {
  id: true,
  idx: true,
  name: true,
  device: true,
  size: true,
  status: true,
  rotational: true,
  temp: true,
  numErrors: true,
  fsSize: true,
  fsFree: true,
  fsUsed: true,
  fsType: true,
  type: true,
  color: true,
  transport: true,
  isSpinning: true,
} as const;
const wanted = {
  array: {
    state: true,
    capacity: { kilobytes: { free: true, used: true, total: true } },
    parityCheckStatus: { status: true, date: true, duration: true, errors: true, progress: true },
    parities: slot,
    disks: slot,
    caches: slot,
    boot: slot,
  },
  shares: { id: true, name: true, free: true, used: true, color: true },
} as const;

const problems: Record<string, [state: State, problem: string]> = {
  DISK_NP_MISSING: ['failed', 'Disk is missing'],
  DISK_NP_DSBL: ['failed', 'Disk is disabled and missing'],
  DISK_DSBL: ['failed', 'Disk is disabled'],
  DISK_DSBL_NEW: ['failed', 'Disabled disk was replaced'],
  DISK_WRONG: ['failed', 'Wrong disk in this slot'],
  DISK_INVALID: ['degraded', 'Contents have to be rebuilt'],
};
const arrayProblems: Record<string, string> = {
  STOPPED: 'The array is stopped',
  NEW_ARRAY: 'The array is new and not started',
  RECON_DISK: 'A disk has to be rebuilt',
  DISABLE_DISK: 'A disk is disabled',
  SWAP_DSBL: 'A disabled disk was swapped',
  INVALID_EXPANSION: 'The new disks do not fit',
  PARITY_NOT_BIGGEST: 'The parity disk is too small',
  TOO_MANY_MISSING_DISKS: 'Too many disks are missing',
  NEW_DISK_TOO_SMALL: 'The new disk is too small',
  NO_DATA_DISKS: 'There are no data disks',
};

const isBusy = (parity: Parity | null | undefined) => parity?.status === 'RUNNING' || parity?.status === 'PAUSED';
const isPresent = ({ status }: Slot) => status !== 'DISK_NP';

const identify = (id: string) => {
  const text = bareId(id);
  const [, model, serial] = /^(.+)_([^_]+)$/.exec(text) ?? [];
  return { id: text, model: model?.replaceAll('_', ' '), serial };
};

const title = (name: string) => {
  const text = name.replace(/([a-z])(\d)/gi, '$1 $2').replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export function diskItem(one: Slot, owner: string | undefined, rebuilding: boolean): DiskItem {
  const { id, model, serial } = identify(one.id);
  const errors = Number(one.numErrors ?? 0);
  const [known, text] = problems[one.status ?? ''] ?? [errors > 0 ? 'degraded' : 'healthy', undefined];
  const state = one.status === 'DISK_INVALID' && rebuilding ? 'rebuilding' : known;
  return {
    id,
    name: title(one.name || one.device || id),
    machine: SYSTEM,
    state,
    problem: state === 'rebuilding' ? undefined : (text ?? (errors > 0 ? `${errors} errors` : undefined)),
    type: one.type === 'FLASH' || one.transport === 'usb' ? 'usb' : one.rotational ? 'hdd' : 'ssd',
    size: Number(one.size) * KIB || undefined,
    temperature: one.temp ?? undefined,
    model,
    path: one.device ? `/dev/${one.device}` : undefined,
    serial,
    pool: owner,
  };
}

const order: State[] = ['failed', 'degraded', 'rebuilding', 'healthy'];
const worst = (states: (State | undefined)[]) => order.find((state) => states.includes(state)) ?? 'healthy';

function arrayItem({ array }: Storage, disks: DiskItem[]): PoolItem[] {
  const members = [...array.parities, ...array.disks].filter(isPresent);
  if (members.length === 0) return [];
  const { parityCheckStatus: parity } = array;
  const ill = disks.filter(({ state }) => state === 'failed');
  const lost = array.state === 'TOO_MANY_MISSING_DISKS' || ill.length > array.parities.filter(isPresent).length;
  const own = worst(disks.map(({ state }) => state));
  const stopped = arrayProblems[array.state];
  const state = lost ? 'failed' : stopped ? 'degraded' : own === 'failed' ? 'degraded' : own;
  const first = disks.find(({ state: one }) => one === 'failed' || one === 'degraded');
  const count = array.parities.filter(isPresent).length;
  const busy = isBusy(parity);
  return [
    {
      id: ARRAY,
      name: 'Array',
      machine: SYSTEM,
      state,
      used: Number(array.capacity.kilobytes.used) * KB,
      size: Number(array.capacity.kilobytes.total) * KB,
      layout: count === 0 ? 'No parity' : count === 1 ? '1 parity disk' : `${count} parity disks`,
      disks: disks.map(({ id }) => id),
      progress: busy ? (parity?.progress ?? undefined) : undefined,
      checkedAt: parity && !busy ? endOf(parity) : undefined,
      errors: disks.length > 0 ? sumErrors(members) + (parity?.errors ?? 0) : undefined,
      problem: stopped ?? (first ? `${first.name}: ${first.problem}` : undefined),
      cannot: busy ? ['check'] : stopped || count === 0 ? ['check', 'stopCheck'] : ['stopCheck'],
    },
  ];
}

const sumErrors = (slots: Slot[]) => slots.reduce((sum, { numErrors }) => sum + Number(numErrors ?? 0), 0);

const endOf = ({ date, duration }: Parity) => {
  const start = Date.parse(date ?? '');
  return Number.isNaN(start) ? undefined : start + (duration ?? 0) * 1000;
};

const types: Record<string, string> = { btrfs: 'Btrfs', zfs: 'ZFS', xfs: 'XFS', reiserfs: 'ReiserFS' };
export const poolName = (name: string) => name.replace(/\d+$/, '') || name;

function cacheItems({ array }: Storage, disks: Map<string, DiskItem>): PoolItem[] {
  const groups = new Map<string, Slot[]>();
  for (const one of array.caches.filter(isPresent)) {
    const name = poolName(one.name ?? 'cache');
    groups.set(name, [...(groups.get(name) ?? []), one]);
  }
  return [...groups].map(([name, slots]): PoolItem => {
    const main = slots.find(({ fsSize }) => Number(fsSize) > 0) ?? slots[0]!;
    const members = slots.flatMap((one) => disks.get(one.id) ?? []);
    const own = worst(members.map(({ state }) => state));
    const first = members.find(({ problem }) => problem);
    const type = types[main.fsType?.split(':')[0] ?? ''] ?? main.fsType ?? undefined;
    return {
      id: `pool/${name}`,
      name: title(name),
      machine: SYSTEM,
      state: own === 'failed' && slots.length > 1 ? 'degraded' : own,
      used: Number(main.fsUsed ?? 0) * KB,
      size: Number(main.fsSize ?? 0) * KB,
      layout: [type, slots.length > 1 ? `${slots.length} disks` : undefined].filter(Boolean).join(', ') || undefined,
      disks: members.map(({ id }) => id),
      errors: sumErrors(slots),
      problem: first && `${first.name}: ${first.problem}`,
      cannot: ['check', 'stopCheck'],
    };
  });
}

const shareItem = (one: Share, state: State): Draft<typeof volume> => ({
  id: `share/${one.name ?? bareId(one.id)}`,
  name: one.name ?? bareId(one.id),
  machine: SYSTEM,
  state,
  used: Number(one.used ?? 0) * KB,
  size: (Number(one.used ?? 0) + Number(one.free ?? 0)) * KB || undefined,
  type: 'share',
  path: `/mnt/user/${one.name}`,
  cannot: ['expand', 'rebuild', 'remove'],
});

let space: { diskUsed: number; diskSize: number } | undefined;
export const spaceUsed = () => space ?? {};

export async function collectStorage(lab: NasLab) {
  const found = (await ask<Storage>(lab, 'storage', wanted)) as Storage;
  const { array, shares } = found;
  if (!array) throw new Error('Unraid does not show its array');
  const rebuilding = isBusy(array.parityCheckStatus);
  const ofArray = [...array.parities, ...array.disks].filter(isPresent).map((one) => diskItem(one, ARRAY, rebuilding));
  const ofPools = new Map(
    array.caches
      .filter(isPresent)
      .map((one) => [one.id, diskItem(one, `pool/${poolName(one.name ?? 'cache')}`, false)]),
  );
  const boot = array.boot ? [diskItem(array.boot, undefined, false)] : [];
  const pools = [...arrayItem(found, ofArray), ...cacheItems(found, ofPools)];
  const sum = (field: 'used' | 'size') => pools.reduce((all, one) => all + one[field], 0);
  const isFirst = space === undefined;
  space = sum('size') > 0 ? { diskUsed: sum('used'), diskSize: sum('size') } : undefined;
  if (isFirst && space) lab.refresh('system');
  const state = pools.find(({ id }) => id === ARRAY)?.state === 'failed' ? 'failed' : 'healthy';
  const known = new Set<string>();
  return {
    pool: pools,
    disk: [...ofArray, ...ofPools.values(), ...boot].filter(({ id }) => !known.has(id) && known.add(id)),
    volume: (shares ?? []).map((one) => shareItem(one, state)),
  };
}

const results: Record<string, 'succeeded' | 'failed'> = {
  COMPLETED: 'succeeded',
  CANCELLED: 'failed',
  FAILED: 'failed',
};
const whys: Record<string, string> = { CANCELLED: 'Was canceled', FAILED: 'Did not finish' };

export function jobOf(now: Parity | null | undefined, history: Parity[]): Draft<typeof job>[] {
  const past = history.filter(({ status, date }) => results[status] && date);
  const busy = isBusy(now);
  if (!now && past.length === 0) return [];
  const [last] = past;
  const errors = last?.errors ?? 0;
  const started = Date.parse((busy ? now?.date : last?.date) ?? '');
  return [
    {
      id: 'parity',
      name: 'Parity check',
      machine: SYSTEM,
      state: busy ? 'running' : last ? (errors > 0 ? 'failed' : results[last.status]!) : 'scheduled',
      enabled: true,
      lastAt: Number.isNaN(started) ? undefined : started,
      took: busy || !last?.duration ? undefined : last.duration * 1000,
      problem: busy || !last ? undefined : errors > 0 ? `${errors} errors found` : whys[last.status],
      runs: past.slice(0, MOST_RUNS).map(({ date, duration, status, errors: count }) => ({
        at: Date.parse(date!),
        result: count ? 'failed' : results[status]!,
        ...(duration ? { took: duration * 1000 } : {}),
      })),
      cannot: [busy ? 'run' : 'stop', 'enable', 'disable'],
    },
  ];
}

export async function collectJobs(lab: NasLab) {
  const parity = { status: true, date: true, duration: true, errors: true } as const;
  const { array, parityHistory } = await ask<{ array: Storage['array']; parityHistory: Parity[] }>(lab, 'jobs', {
    array: { parityCheckStatus: { ...parity, progress: true }, parities: { status: true } },
    parityHistory: parity,
  });
  if (!array?.parities?.some((one) => one.status !== 'DISK_NP')) return { job: [] };
  return { job: jobOf(array.parityCheckStatus, parityHistory ?? []) };
}

export async function checkParity(lab: NasLab, start: boolean) {
  await change(
    lab,
    start ? 'mutation { parityCheck { start(correct: true) } }' : 'mutation { parityCheck { cancel } }',
  );
  lab.refresh('storage');
  lab.refresh('jobs');
}
