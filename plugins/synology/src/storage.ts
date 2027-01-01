import type { Draft, disk, pool, volume } from '@labstead/sdk';
import { dsm, maybe } from './dsm.ts';
import type { NasLab } from './options.ts';
import type { Disk, Pool, Progress, Share, Storage, Volume } from './shapes.ts';

type PoolItem = Draft<typeof pool>;
type DiskItem = Draft<typeof disk>;
type VolumeItem = Draft<typeof volume>;
type State = NonNullable<DiskItem['state']>;

const SYSTEM = 'system';
const MIB = 1024 ** 2;
const broken = /crash|fail|critical|danger|read_?only/;
const weak = /degrad|warn|abnormal|missing|exceed|below/;
const mending = /repair|rebuild|sync|expand|migrat|convert/;
const scrubbing = ['manual_running', 'kernel_running', 'schedule_running'];

const healthOf = (word = ''): State => (broken.test(word) ? 'failed' : weak.test(word) ? 'degraded' : 'healthy');
const order: State[] = ['failed', 'degraded', 'rebuilding', 'healthy'];
const worst = (...states: State[]) => order.find((state) => states.includes(state)) ?? 'healthy';
const human = (word: string) => {
  const text = word.replaceAll('_', ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const percentOf = ({ percent }: Progress = {}) => {
  const value = Number(percent ?? -1);
  return value >= 0 ? Math.min(100, value) : undefined;
};
const isMending = ({ step = '' }: Progress = {}) => mending.test(step);

export function spaceState({ status, summary_status, space_status: space, progress }: Pool | Volume): State {
  const known = healthOf(space?.show_danger ? 'danger' : (space?.summary_status ?? summary_status ?? status));
  return known !== 'failed' && (isMending(progress) || mending.test(status)) ? 'rebuilding' : known;
}

const layouts: Record<string, string> = {
  basic: 'Basic',
  jbod: 'JBOD',
  linear: 'JBOD',
  raid_linear: 'JBOD',
  shr: 'SHR',
  shr_without_disk_protect: 'SHR without protection',
  shr_with_1_disk_protect: 'SHR',
  shr_with_2_disk_protect: 'SHR-2',
  raid_f1: 'RAID F1',
  'raid_5+spare': 'RAID 5 with spare',
};
export const layoutOf = (type: string | undefined) =>
  type === undefined ? undefined : (layouts[type] ?? type.replace(/^raid_(\d+)$/, 'RAID $1').replaceAll('_', ' '));

export const isScrubbing = ({ scrubbingStatus = '' }: Pool) => scrubbing.includes(scrubbingStatus);
const belongs = (one: Volume, to: Pool) => one.pool_path === to.id || to.deploy_path === one.id;
export const poolName = ({ num_id: number }: Pool) => `Storage pool ${number}`;
const volumeName = ({ num_id: number }: Volume) => `Volume ${number}`;
const diskId = ({ serial, id }: Disk) => serial?.trim() || id;

function poolItem(one: Pool, volumes: Volume[], disks: Map<string, string>): PoolItem {
  const state = spaceState(one);
  const busy = isScrubbing(one);
  const may = one.data_scrubbing?.can_do_manual ?? one.can_do?.data_scrubbing ?? false;
  return {
    id: one.id,
    name: poolName(one),
    machine: SYSTEM,
    state,
    used: volumes.filter((volume) => belongs(volume, one)).reduce((sum, { size }) => sum + Number(size.used), 0),
    size: Number(one.size.total),
    layout: layoutOf(one.device_type),
    disks: [...one.disks, ...(one.spares ?? []).map(({ id }) => id)].flatMap((id) => disks.get(id) ?? []),
    progress: percentOf(one.progress),
    checkedAt: one.last_done_time ? one.last_done_time * 1000 : undefined,
    problem: state === 'healthy' || state === 'rebuilding' ? undefined : human(one.space_status?.detail ?? one.status),
    cannot: [...(busy ? ['check'] : ['stopCheck']), ...(may || busy ? [] : ['check'])],
  };
}

const lifeOf = ({ remain_life: life }: Disk) => {
  const value = typeof life === 'object' ? (life.trustable === false ? -1 : life.value) : (life ?? -1);
  return value >= 0 && value <= 100 ? value : undefined;
};

export function diskItem(one: Disk, pools: Pool[]): DiskItem {
  const bad = one.unc !== undefined && one.unc >= 0 ? one.unc : undefined;
  const low = one.below_remain_life_thr || one.exceed_bad_sector_thr;
  const words = [one.overview_status ?? one.status, one.smart_status].map((word) => word ?? '');
  const state = worst(...words.map(healthOf), low || bad ? 'degraded' : 'healthy');
  const reason = words.find((word) => healthOf(word) === state);
  const owner = pools.find(({ id, disks, spares = [] }) =>
    [...disks, ...spares.map((spare) => spare.id), one.used_by === id ? one.id : ''].includes(one.id),
  );
  return {
    id: diskId(one),
    name: one.longName || one.name,
    machine: SYSTEM,
    state,
    problem: state === 'healthy' ? undefined : bad ? `${bad} bad sectors` : reason ? human(reason) : 'Almost worn out',
    type: one.isSsd ? 'ssd' : 'hdd',
    size: Number(one.size_total) || undefined,
    lifeLeft: lifeOf(one),
    badSectors: bad,
    temperature: one.temp && one.temp > 0 ? one.temp : undefined,
    model: [one.vendor?.trim(), one.model?.trim()].filter(Boolean).join(' ') || undefined,
    path: one.device,
    serial: one.serial?.trim() || undefined,
    pool: owner?.id,
    cannot: one.smart_testing || one.smart_test_support === false ? ['test'] : undefined,
  };
}

function volumeItem(one: Volume, pools: Pool[]): VolumeItem {
  const state = spaceState(one);
  return {
    id: one.id,
    name: volumeName(one),
    machine: SYSTEM,
    state,
    problem: one.is_locked
      ? 'Locked, enter its key in DSM'
      : state === 'healthy' || state === 'rebuilding'
        ? undefined
        : human(one.space_status?.detail ?? one.status),
    used: Number(one.size.used),
    size: Number(one.size.total),
    type: 'volume',
    path: one.vol_path,
    pool: pools.find((candidate) => belongs(one, candidate))?.id,
    cannot: ['expand', 'rebuild', 'remove'],
  };
}

function shareItem(one: Share, volumes: Volume[], pools: Pool[]): VolumeItem {
  const home = volumes.find(({ vol_path: path }) => path === one.vol_path);
  const state = home ? spaceState(home) : 'healthy';
  return {
    id: `share/${one.uuid || one.name}`,
    name: one.name,
    machine: SYSTEM,
    state,
    problem: home && (state === 'degraded' || state === 'failed') ? `${volumeName(home)} has a problem` : undefined,
    used: one.share_quota_used ? Math.round(one.share_quota_used * MIB) : undefined,
    size: one.quota_value ? one.quota_value * MIB : home ? Number(home.size.total) : undefined,
    type: 'share',
    path: `${one.vol_path}/${one.name}`,
    pool: home && pools.find((candidate) => belongs(home, candidate))?.id,
    cannot: ['expand', 'rebuild', 'remove'],
  };
}

let space: { diskUsed: number; diskSize: number } | undefined;
export const spaceUsed = () => space ?? {};

export const readStorage = (lab: NasLab) =>
  dsm<Storage>(lab, 'SYNO.Storage.CGI.Storage', 'load_info', { timeout: '18s' });

export async function collectStorage(lab: NasLab) {
  const [{ disks, storagePools: pools, volumes }, shares] = await Promise.all([
    readStorage(lab),
    maybe(
      dsm<{ shares: Share[] }>(lab, 'SYNO.Core.Share', 'list', {
        shareType: 'all',
        additional: ['share_quota', 'hidden', 'is_exfat_share'],
      }),
    ),
  ]);
  const ids = new Map(disks.map((one) => [one.id, diskId(one)]));
  const sum = (field: 'used' | 'total') => volumes.reduce((all, { size }) => all + Number(size[field]), 0);
  const isFirst = space === undefined;
  space = volumes.length > 0 ? { diskUsed: sum('used'), diskSize: sum('total') } : undefined;
  if (isFirst && space) lab.refresh('system');
  return {
    pool: pools.map((one) => poolItem(one, volumes, ids)),
    disk: disks.map((one) => diskItem(one, pools)),
    volume: [
      ...volumes.map((one) => volumeItem(one, pools)),
      ...(shares?.shares ?? []).filter((one) => !one.is_usb_share).map((one) => shareItem(one, volumes, pools)),
    ],
  };
}

export async function scrub(lab: NasLab, id: string, start: boolean) {
  const { storagePools } = await readStorage(lab);
  const one = storagePools.find((candidate) => candidate.id === id);
  if (!one) throw new Error('This storage pool no longer exists');
  if (start && spaceState(one) !== 'healthy') throw new Error('DSM only checks a pool that is healthy');
  const single = one.raidType === 'single' && one.deploy_path?.startsWith('volume');
  const api = single ? 'SYNO.Storage.CGI.Volume' : 'SYNO.Storage.CGI.Pool';
  await dsm(lab, api, start ? 'data_scrubbing' : 'cancel_data_scrubbing', {
    space_id: id,
    ...(start ? { force: false } : {}),
  });
  lab.refresh('storage');
  lab.refresh('jobs');
}

export async function testDisk(lab: NasLab, id: string, length: string | undefined) {
  const one = (await readStorage(lab)).disks.find((candidate) => diskId(candidate) === id);
  if (!one) throw new Error('This disk is no longer in the NAS');
  await dsm(lab, 'SYNO.Core.Storage.Disk', 'do_smart_test', {
    device: one.device,
    type: length === 'long' ? 'extend' : 'quick',
  });
  lab.refresh('storage');
}
