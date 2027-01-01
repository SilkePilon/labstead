import { type Health, type Mount, type Pool, type Storage, some } from '../facts.ts';
import { linesOf, type Sections } from '../rounds.ts';
import { readZfs } from '../zfs.ts';

const plainPath = (path: string) =>
  path.replace(/\\(\d{3})/g, (_all, code: string) => String.fromCharCode(Number.parseInt(code, 8)));

export function sizesOf(lines: string[]): Map<string, { used: number; size: number }> {
  const sizes = new Map<string, { used: number; size: number }>();
  for (const line of lines) {
    const [, used, free, path] = /\s\d+\s+(\d+)\s+(-?\d+)\s+(?:\d+%|-)\s+(\/.*)$/.exec(line) ?? [];
    if (path) sizes.set(path, { used: Number(used) * 1024, size: (Number(used) + Math.max(0, Number(free))) * 1024 });
  }
  return sizes;
}

function mountsOf(lines: string[]): Mount[] {
  const sizes = sizesOf(lines);
  const mounts = new Map<string, Mount>();
  for (const line of lines) {
    const [, device, type, options, place] = /^mount (\S+) (\S+) (\S+) (.*)$/.exec(line) ?? [];
    if (!device || !type || !place) continue;
    const path = plainPath(place);
    const size = sizes.get(path);
    if (!size || size.size === 0) continue;
    const before = mounts.get(device);
    if (before && before.path.length <= path.length) continue;
    mounts.set(device, { device, type, path, ...size, readOnly: /emergency_ro/.test(options!) });
  }
  const list = [...mounts.values()];
  const inner = list.some(({ type }) => type === 'overlay') && list.some(({ path }) => path === '/overlay');
  return inner ? list.filter(({ path }) => path !== '/') : list;
}

const levels: Record<string, string> = {
  raid0: 'RAID 0',
  raid1: 'RAID 1',
  raid4: 'RAID 4',
  raid5: 'RAID 5',
  raid6: 'RAID 6',
  raid10: 'RAID 10',
  linear: 'Linear',
};

export function readMdstat(lines: string[]): (Pool & { device: string })[] {
  const pools: (Pool & { device: string })[] = [];
  for (const line of lines) {
    const [, device, active, level, members] =
      /^(md\S*) : (active|inactive)(?: \([^)]*\))?(?: (raid\d+|linear))?(.*)$/.exec(line) ?? [];
    if (device) {
      const failed = [...(members ?? '').matchAll(/(\w+)\[\d+\]\(F\)/g)].map(([, disk]) => disk!);
      pools.push({
        device,
        name: device,
        state: active === 'active' ? 'healthy' : 'failed',
        layout: levels[level ?? ''] ?? level,
        disks: [...(members ?? '').matchAll(/(\w+)\[\d+\]/g)].map(([, disk]) => disk!),
        problem:
          active === 'active'
            ? failed.length > 0
              ? `${failed.join(', ')} failed`
              : undefined
            : 'The array does not run',
      });
      continue;
    }
    const pool = pools.at(-1);
    if (!pool) continue;
    const size = /^\s+(\d+) blocks/.exec(line)?.[1];
    if (size) pool.size = Number(size) * 1024;
    const [, wanted, present] = /\[(\d+)\/(\d+)\]/.exec(line) ?? [];
    if (wanted && Number(present) < Number(wanted)) {
      pool.state = 'degraded';
      pool.problem ??= `${Number(wanted) - Number(present)} of ${wanted} disks missing`;
    }
    const [, work, done] = /(recovery|resync|reshape|check)\s*=\s*([\d.]+)%/.exec(line) ?? [];
    if (work) {
      pool.progress = Number(done);
      if (work !== 'check') pool.state = 'rebuilding';
    }
  }
  return pools.map((pool) => some(pool));
}

const diskOf = (part: string) => part.replace(/^(nvme\d+n\d+|mmcblk\d+)p\d+$|^([a-z]+)\d+$/, '$1$2');

function readBtrfs(name: string, lines: string[], mounts: Mount[]): Pool | undefined {
  const value = (key: string) => lines.find((line) => line.startsWith(`${key} `))?.slice(key.length + 1);
  const devices = value('devices')?.split(' ').filter(Boolean) ?? [];
  if (devices.length < 2) return undefined;
  const mount = mounts.find(({ device }) => devices.includes(device.replace('/dev/', '')));
  const missing = lines.filter((line) => line.endsWith('/missing:1')).length;
  let errors = 0;
  for (const line of lines) errors += Number(/error_stats:\w+ (\d+)$/.exec(line)?.[1] ?? 0);
  const layout = value('layout');
  const state: Health = missing > 0 || errors > 0 ? 'degraded' : 'healthy';
  return some({
    name: value('label') ?? name.slice(0, 8),
    state,
    used: mount?.used,
    size: mount?.size,
    layout: levels[layout ?? ''] ?? (layout === 'single' ? 'Single' : layout),
    disks: devices.map(diskOf),
    errors,
    problem: missing > 0 ? 'A disk is missing' : errors > 0 ? `${errors} read or write errors` : undefined,
  });
}

export function readStorage(sections: Sections, system: string): Storage {
  const lines = linesOf(sections, 'mounts');
  const mounts = mountsOf(lines);
  const hidden = system === 'synology' ? new Set(['md0', 'md1']) : new Set<string>();
  const arrays = readMdstat(lines)
    .filter(({ device }) => !hidden.has(device))
    .map(({ device, ...pool }) => {
      const mount = mounts.find((one) => one.device === `/dev/${device}`);
      return { ...pool, disks: pool.disks.map(diskOf), ...(mount ? { used: mount.used, size: mount.size } : {}) };
    });
  const btrfs = [...sections].flatMap(([name, own]) =>
    name.startsWith('btrfs ') ? (readBtrfs(name.slice(6), own, mounts) ?? []) : [],
  );
  return { mounts, pools: [...arrays, ...btrfs, ...readZfs(sections, diskOf)] };
}
