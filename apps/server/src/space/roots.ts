import { isWithin, nameOf } from './paths.ts';
import type { Mount, Remote } from './script/read.ts';

export interface RootMount {
  path: string;
  shows: string;
  fresh: boolean;
}
export interface RootPlan {
  id: string;
  machine: string;
  name: string;
  total: number;
  used: number;
  free: number;
  asleep: Mount['asleep'];
  mounts: RootMount[];
  around: string[];
  remote?: string;
}

const LEAST_DISK = 1e9;
const keyOf = (mount: Mount) => (mount.type === 'zfs' ? `zfs:${mount.source.split('/')[0]}` : mount.source);
const volumeOf = (mount: Mount) => mount.options.find((option) => option.startsWith('subvolid='));
const shortest = (a: { path: string }, b: { path: string }) =>
  a.path.length - b.path.length || (a.path < b.path ? -1 : 1);
const nameFor = (path: string, key: string) =>
  key.startsWith('zfs:') ? key.slice(4) : path === '/' ? 'System disk' : nameOf(path);

const distinct = (mounts: Mount[]) => {
  const kept: Mount[] = [];
  for (const mount of [...mounts].sort((a, b) => a.root.length - b.root.length || shortest(a, b))) {
    const covered = kept.some(
      (one) =>
        one.source === mount.source && volumeOf(one) === volumeOf(mount) && isWithin(mount.root, one.root || '/'),
    );
    if (!covered) kept.push(mount);
  }
  return kept.sort(shortest);
};

const branchesOf = (union: Mount, mounts: Mount[]) => {
  const named = union.source
    .split(':')
    .map((one) => one.replace(/=.*$/, ''))
    .filter((one) => one.startsWith('/'));
  const isBranch = (path: string) =>
    named.length
      ? named.some((one) => path === one || isWithin(one, path))
      : /^\/mnt\/(disk\d+|cache[^/]*)$/.test(path);
  return mounts
    .filter((mount) => mount.path !== '/' && isBranch(mount.path))
    .map((mount) => ({ mount, from: named.find((one) => isWithin(one, mount.path)) ?? mount.path }));
};

export const planRoots = (machine: string, all: Mount[], remotes: Remote[]): RootPlan[] => {
  const mounts = all
    .filter((mount) => !mount.union && mount.total >= LEAST_DISK)
    .map((mount) => {
      const below =
        mount.type === 'overlay' &&
        all.find((one) => one.type !== 'overlay' && one.total === mount.total && Math.abs(one.used - mount.used) < 1e9);
      return below ? { ...mount, source: below.source, root: `overlay:${mount.root}` } : mount;
    });
  const around = [...all, ...remotes].map((mount) => mount.path);
  const timed = (mount: Mount) => !mount.options.includes('noatime');
  const plans: RootPlan[] = [];
  const taken = new Set<Mount>();

  for (const union of all.filter((mount) => mount.union).sort(shortest)) {
    const parts = branchesOf(union, mounts).filter(({ mount }) => !taken.has(mount));
    if (!parts.length) continue;
    for (const { mount } of parts) taken.add(mount);
    plans.push({
      id: `${machine}:${union.path}`,
      machine,
      name: nameOf(union.path),
      total: parts.reduce((sum, { mount }) => sum + mount.total, 0),
      used: parts.reduce((sum, { mount }) => sum + mount.used, 0),
      free: parts.reduce((sum, { mount }) => sum + mount.free, 0),
      asleep: parts.some(({ mount }) => mount.asleep === 'yes') ? 'yes' : parts[0]!.mount.asleep,
      mounts: parts.map(({ mount, from }) => ({ path: from, shows: union.path, fresh: timed(mount) })),
      around,
    });
  }

  const groups = Map.groupBy(
    mounts.filter((mount) => !taken.has(mount)),
    keyOf,
  );
  for (const [key, group] of groups) {
    const list = distinct(group);
    const first = list[0]!;
    const zfs = first.type === 'zfs';
    const used = zfs ? list.reduce((sum, mount) => sum + mount.used, 0) : first.used;
    plans.push({
      id: `${machine}:${first.path}`,
      machine,
      name: nameFor(first.path, key),
      total: zfs ? used + first.free : first.total,
      used,
      free: first.free,
      asleep: list.some((mount) => mount.asleep === 'yes') ? 'yes' : first.asleep,
      mounts: list.map((mount) => ({ path: mount.path, shows: mount.path, fresh: timed(mount) })),
      around,
    });
  }
  return plans.sort((a, b) => b.total - a.total);
};

export const serverOf = ({ type, source }: Remote): string | undefined => {
  if (/^(cifs|smb3|smbfs)$/.test(type)) return source.replace(/^\/\/([^@/]*@)?/, '').split('/')[0] || undefined;
  const host = /^\[(.+)\]:|^([^:]+):/.exec(source);
  return host?.[1] ?? host?.[2]?.replace(/^.*@/, '');
};
export const planRemote = (machine: string, remote: Remote, around: string[]): RootPlan => ({
  id: `${machine}:${remote.path}`,
  machine,
  name: nameOf(remote.path),
  total: 0,
  used: 0,
  free: 0,
  asleep: 'unknown',
  mounts: [{ path: remote.path, shows: remote.path, fresh: false }],
  around,
  remote: remote.source,
});
