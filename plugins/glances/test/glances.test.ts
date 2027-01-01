import { openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { diskOf, heatOf, uptimeOf } from '../src/facts.ts';

const folder = new URL('..', import.meta.url);
const gone = reply(404, { detail: 'Not Found' });
const MB = 1024 ** 2;
const GB = 1024 ** 3;
const system = {
  os_name: 'Linux',
  hostname: 'mini',
  linux_distro: 'Debian GNU/Linux 13',
  os_version: '6.12.63',
};
const shared = (version: number) => ({
  [`GET /api/${version}/system`]: system,
  [`GET /api/${version}/mem`]: { total: 8 * GB, available: 5 * GB, used: 3.5 * GB },
  [`GET /api/${version}/memswap`]: { total: 0, used: 0 },
  [`GET /api/${version}/load`]: { min1: 0.5, cpucore: 4 },
  [`GET /api/${version}/quicklook`]: { cpu_name: 'Intel N100' },
  [`GET /api/${version}/ip`]: { address: '192.0.2.10' },
});
const disks = [
  { device_name: '/dev/sda1', fs_type: 'ext4', mnt_point: '/', size: 100 * GB, used: 40 * GB, free: 55 * GB },
  { device_name: '/dev/sda1', fs_type: 'ext4', mnt_point: '/etc/hosts', size: 100 * GB, used: 40 * GB, free: 55 * GB },
  { device_name: 'nas:/media', fs_type: 'nfs4', mnt_point: '/media', size: 900 * GB, used: 800 * GB, free: 100 * GB },
];
const heat = [
  { label: 'Composite', unit: 'C', value: 60, type: 'temperature_core' },
  { label: 'Core 0', unit: 'C', value: 48, type: 'temperature_core' },
  { label: 'Core 1', unit: 'C', value: 51, type: 'temperature_core' },
  { label: 'Battery', unit: '%', value: 96, type: 'battery' },
];
const five = {
  ...shared(5),
  'GET /api/5/version': { version: '5.0.1' },
  'GET /api/5/cpu': { total: 12.5, idle: 87, cpucore: 4 },
  'GET /api/5/uptime': { seconds: 3600 },
  'GET /api/5/fs': { data: disks },
  'GET /api/5/sensors': { data: heat },
  'GET /api/5/gpu': { data: [] },
  'GET /api/5/network': {
    data: [
      { interface_name: 'lo', bytes_recv: 999, bytes_sent: 999, bytes_recv_cumul: 5 },
      { interface_name: 'eth0', bytes_recv: 1000, bytes_sent: 200, bytes_recv_cumul: 5 * MB },
    ],
  },
};
const four = {
  ...shared(4),
  'GET /api/5/version': gone,
  'GET /api/4/version': '4.5.11',
  'GET /api/4/cpu': { total: 0, idle: 0, cpucore: 4 },
  'GET /api/4/uptime': '2 days, 1:00:00',
  'GET /api/4/fs': disks,
  'GET /api/4/sensors': heat,
  'GET /api/4/gpu': gone,
  'GET /api/4/network': [
    { interface_name: 'eth0', bytes_recv: 15_000, bytes_recv_rate_per_sec: 1000, bytes_sent_rate_per_sec: 200 },
  ],
};
const fields = { address: 'http://192.0.2.10:61208' };

it.each([
  ['5.0.1', five, 12.5],
  ['4.5.11', four, undefined],
])('reads Glances %s', async (version, answers, cpu) => {
  await using plugin = await openPlugin(folder, { answers, fields });
  expect(await plugin.test()).toMatchObject({ version });
  const { machine } = await plugin.collect();
  expect(machine![0]).toMatchObject({
    name: 'mini',
    hostnames: ['mini'],
    ips: ['192.0.2.10'],
    os: 'Debian',
    osVersion: '13',
    memoryUsed: 3 * GB,
    diskUsed: 40 * GB,
    diskSize: 100 * GB,
    temperature: 51,
    download: 1000,
    upload: 200,
  });
  expect(machine![0].cpu).toBe(cpu);
});

it('does not take the name or address of a container for the machine', async () => {
  const answers = {
    ...five,
    'GET /api/5/system': { ...system, hostname: '4f0a1b2c3d4e' },
    'GET /api/5/ip': { address: '172.17.0.3' },
  };
  await using plugin = await openPlugin(folder, { answers, fields: { address: 'http://127.0.0.1:61208' } });
  const { machine } = await plugin.collect();
  expect(machine![0]).toMatchObject({ name: '127.0.0.1', hostnames: [], ips: [] });
});

it('says what is wrong', async () => {
  await using locked = await openPlugin(folder, { answers: { 'GET /api/5/version': reply(401) }, fields });
  await expect(locked.test()).rejects.toMatchObject({ code: 'login' });
  const nothing = { 'GET /api/5/version': gone, 'GET /api/4/version': gone, 'GET /api/3/version': gone };
  await using other = await openPlugin(folder, { answers: nothing, fields });
  await expect(other.test()).rejects.toThrow('No Glances API answers there');
  await using broken = await openPlugin(folder, { answers: { 'GET /api/5/version': '<html>' }, fields });
  await expect(broken.test()).rejects.toThrow('This is not Glances');
});

it('counts the free space of a ZFS pool once', () => {
  const dataset = (name: string, used: number) => ({
    device_name: `tank/${name}`,
    fs_type: 'zfs',
    mnt_point: `/tank/${name}`,
    size: used + 50,
    used,
    free: 50,
  });
  expect(diskOf([dataset('a', 10), dataset('b', 20)])).toEqual({ diskUsed: 30, diskSize: 80 });
  expect(diskOf([])).toEqual({});
});

it('reads Fahrenheit and short uptimes', () => {
  expect(heatOf([{ label: 'Tctl', unit: 'F', value: 122, type: 'temperature_core' }])).toBe(50);
  expect(uptimeOf('0:01:05')).toBe(65_000);
  expect(uptimeOf('soon')).toBeUndefined();
});
