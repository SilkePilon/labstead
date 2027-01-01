import { describe, expect, it } from 'vitest';
import { planRoots, serverOf } from '../../src/space/roots.ts';
import type { Mount } from '../../src/space/script/read.ts';
import { nextNight } from '../../src/space/time.ts';

const TB = 1e12;
const mount = (path: string, more: Partial<Mount> = {}): Mount => ({
  type: 'ext4',
  source: `/dev${path}`,
  root: '/',
  path,
  options: ['rw', 'relatime'],
  total: 4 * TB,
  used: TB,
  free: 3 * TB,
  disks: ['sda'],
  asleep: 'no',
  union: false,
  ...more,
});
const shown = (mounts: Mount[]) =>
  planRoots('nas', mounts, []).map((plan) => [plan.id, plan.mounts.map((one) => one.path)]);

describe('disks and pools', () => {
  it('joins the datasets of a pool and counts the free space once', () => {
    const zfs = (path: string, source: string, used: number) =>
      mount(path, { type: 'zfs', source, used, free: 2 * TB, total: used + 2 * TB });
    const plans = planRoots('nas', [zfs('/tank', 'tank', 0.5 * TB), zfs('/tank/media', 'tank/media', 3 * TB)], []);
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ id: 'nas:/tank', name: 'tank', used: 3.5 * TB, total: 5.5 * TB, free: 2 * TB });
    expect(plans[0]!.mounts.map((one) => one.path)).toEqual(['/tank', '/tank/media']);
  });
  it('measures a folder that is mounted twice only once', () => {
    const disk = { source: '/dev/sda1' };
    expect(
      shown([mount('/srv', disk), mount('/export/media', { ...disk, root: '/media' }), mount('/copy', disk)]),
    ).toEqual([['nas:/srv', ['/srv']]]);
  });
  it('keeps the subvolumes of one disk together', () => {
    const part = (path: string, root: string, id: number) =>
      mount(path, { type: 'btrfs', source: '/dev/sda3', root, options: ['rw', `subvolid=${id}`] });
    expect(
      shown([part('/home', '/home', 256), part('/', '/root', 257), part('/var/data', '/root/var/data', 257)]),
    ).toEqual([['nas:/', ['/', '/home']]]);
  });
  it('shows disks behind a union as one place', () => {
    const union = mount('/mnt/storage', { type: 'fuse.mergerfs', source: '/mnt/a:/mnt/b', union: true, total: 8 * TB });
    const plans = planRoots('nas', [mount('/mnt/a'), mount('/mnt/b', { asleep: 'yes' }), union, mount('/')], []);
    expect(plans.map((plan) => plan.id)).toEqual(['nas:/mnt/storage', 'nas:/']);
    expect(plans[0]).toMatchObject({ total: 8 * TB, used: 2 * TB, asleep: 'yes' });
    expect(plans[0]!.mounts).toEqual([
      { path: '/mnt/a', shows: '/mnt/storage', fresh: true },
      { path: '/mnt/b', shows: '/mnt/storage', fresh: true },
    ]);
    const shares = mount('/mnt/user', { type: 'fuse.shfs', source: 'shfs', union: true });
    expect(shown([mount('/mnt/disk1'), mount('/mnt/disk2'), mount('/mnt/cache'), shares])[0]![1]).toHaveLength(3);
  });
  it('leaves out small partitions and joins the root of a container with its disk', () => {
    expect(shown([mount('/efi', { total: 5e8, used: 1e6 })])).toEqual([]);
    const disk = { total: TB, used: 0.5 * TB };
    expect(shown([mount('/', { type: 'overlay', source: 'overlay', ...disk }), mount('/config', disk)])).toEqual([
      ['nas:/', ['/', '/config']],
    ]);
  });
  it('reads which machine serves a share', () => {
    const server = (type: string, source: string) => serverOf({ type, source, root: '/', path: '/mnt' });
    expect(server('nfs4', 'nas.home.example:/export/media')).toBe('nas.home.example');
    expect(server('nfs', '[fd00::5]:/export')).toBe('fd00::5');
    expect(server('cifs', '//nas/media')).toBe('nas');
    expect(server('fuse.sshfs', 'alex@nas:/srv')).toBe('nas');
  });
});

describe('the next night', () => {
  const at = (text: string) => Date.parse(text);
  it('is 3 o’clock in the time zone of the lab', () => {
    expect(nextNight(at('2027-01-01T20:00:00Z'), 'Europe/Berlin')).toBe(at('2027-01-02T02:00:00Z'));
    expect(nextNight(at('2027-01-01T01:59:00Z'), 'Europe/Berlin')).toBe(at('2027-01-01T02:00:00Z'));
    expect(nextNight(at('2027-01-01T02:00:00Z'), 'Europe/Berlin')).toBe(at('2027-01-02T02:00:00Z'));
    expect(nextNight(at('2027-07-01T12:00:00Z'), 'America/New_York')).toBe(at('2027-07-02T07:00:00Z'));
    expect(nextNight(at('2027-07-01T12:00:00Z'), 'not a zone')).toBe(at('2027-07-02T03:00:00Z'));
  });
});
