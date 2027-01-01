import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { readAbout } from '../src/about.ts';
import { nextRun } from '../src/cron.ts';
import { readBroken, readJobs, spanOf } from '../src/jobs.ts';
import { readPlugged } from '../src/linux/disks.ts';
import { readLive, readSensors } from '../src/linux/live.ts';
import { readMdstat, readStorage } from '../src/linux/storage.ts';
import { between } from '../src/reader.ts';
import { readSmart } from '../src/smart.ts';
import { readTop } from '../src/top.ts';

const rows = (text: string) => text.trim().split('\n');
const gib = 2 ** 30;

test('reads RAID arrays that are whole, broken and being rebuilt', () => {
  const pools = readMdstat(
    `Personalities : [raid1] [raid6] [raid5] [raid4]
md0 : active raid1 sdb1[1] sda1[0]
      976630464 blocks super 1.2 [2/2] [UU]
      bitmap: 0/8 pages [0KB], 65536KB chunk

md1 : active raid5 sde1[3] sdd1[1](F) sdc1[0]
      1953260544 blocks super 1.2 level 5, 512k chunk, algorithm 2 [3/2] [U_U]

md2 : active raid1 sdg1[2] sdf1[0]
      976630464 blocks super 1.2 [2/1] [U_]
      [==>..................]  recovery = 12.6% (123/976) finish=127.5min speed=33440K/sec

unused devices: <none>`.split('\n'),
  );
  expect(pools).toMatchObject([
    { name: 'md0', state: 'healthy', layout: 'RAID 1', disks: ['sdb1', 'sda1'], size: 976630464 * 1024 },
    { name: 'md1', state: 'degraded', layout: 'RAID 5', problem: 'sdd1 failed' },
    { name: 'md2', state: 'rebuilding', progress: 12.6, problem: '1 of 2 disks missing' },
  ]);
});

test('reads a degraded ZFS pool without counting it twice', () => {
  const sections = new Map([
    ['mounts', []],
    ['zpool', ['tank\t11991548690432\t4398046511104\tDEGRADED']],
    ['zfs', ['tank\t2932031007402\t4733485948600']],
    [
      'zstatus',
      `  pool: tank
 state: DEGRADED
  scan: scrub repaired 0B in 05:12:33 with 0 errors on Sun Dec 13 05:36:34 2026
config:

	NAME                        STATE     READ WRITE CKSUM
	tank                        DEGRADED     0     0     0
	  raidz1-0                  DEGRADED     0     0     0
	    sda                     ONLINE       0     0     0
	    sdb                     FAULTED      3     0     2  too many errors
	    sdc                     ONLINE       0     0     0

errors: No known data errors`.split('\n'),
    ],
  ]);
  const { pools } = readStorage(sections, 'debian');
  expect(pools).toEqual([
    {
      name: 'tank',
      apart: true,
      state: 'degraded',
      used: 2932031007402,
      size: 2932031007402 + 4733485948600,
      layout: 'RAIDZ1',
      disks: ['sda', 'sdb', 'sdc'],
      checkedAt: Date.UTC(2026, 11, 13, 5, 36, 34),
      errors: 5,
      problem: 'sdb is faulted',
    },
  ]);
});

test('leaves bind mounts and repeated devices out', () => {
  const { mounts } = readStorage(
    new Map([
      [
        'mounts',
        rows(`
mount /dev/sda2 ext4 rw,relatime /
mount /dev/sda2 ext4 rw,relatime /srv/apps
mount /dev/sdb1 xfs rw,relatime /mnt/media\\040files
mount /dev/sdc1 ext4 ro,emergency_ro /mnt/old
Filesystem     1024-blocks      Used Available Capacity Mounted on
/dev/sda2         61255492  12000000  46111492      21% /
/dev/sda2         61255492  12000000  46111492      21% /srv/apps
/dev/sdb1       3905109820 100000000 3805109820       3% /mnt/media files
/dev/sdc1          1000000    500000    500000      50% /mnt/old`),
      ],
    ]),
    'debian',
  );
  expect(mounts.map(({ path, readOnly }) => [path, readOnly])).toEqual([
    ['/', false],
    ['/mnt/media files', false],
    ['/mnt/old', true],
  ]);
});

const fast = (extra: string) =>
  rows(`
/proc/stat:cpu  100 0 100 800 0 0 0 0 0 0
/proc/stat:cpu0 100 0 100 800 0 0 0 0 0 0
/proc/stat:btime 1798700000
/proc/meminfo:MemTotal:        8388608 kB
/proc/meminfo:MemFree:         1048576 kB
/proc/meminfo:MemAvailable:    4194304 kB
/proc/uptime:1000.50 900.00
${extra}`);

test('leaves out memory that ZFS gives back', () => {
  const arc =
    '/proc/spl/kstat/zfs/arcstats:c_min                           4    1073741824\n/proc/spl/kstat/zfs/arcstats:size                            4    3221225472';
  expect(readLive(fast(''), readSensors([])).values.memoryUsed).toBe(4 * gib);
  expect(readLive(fast(arc), readSensors([])).values.memoryUsed).toBe(2 * gib);
});

test('uses the limit of a container', () => {
  const limit =
    '/sys/fs/cgroup/memory.max:536870912\n/sys/fs/cgroup/memory.current:268435456\n/sys/fs/cgroup/memory.stat:inactive_file 67108864';
  expect(readLive(fast(limit), readSensors([])).values).toMatchObject({ memorySize: 536870912, memoryUsed: 201326592 });
});

test('adds up the power of a Raspberry Pi 5', () => {
  const rails = `     3V3_SYS_A current(1)=0.50000000A
     VDD_CORE_A current(7)=2.00000000A
     3V3_SYS_V volt(9)=3.30000000V
     VDD_CORE_V volt(15)=0.90000000V`;
  expect(readLive(fast(rails), readSensors([])).values.power).toBeCloseTo(3.45);
});

test('calculates from the difference of two rounds', () => {
  const counters = (at: number, busy: number, total: number, received: number, joules: number) => ({
    at,
    cpu: [{ busy, total }],
    network: { eth0: { received, sent: 0 } },
    energy: { 'intel-rapl:0': { value: joules * 1e6, range: 1000e6 } },
    rested: {},
  });
  expect(between(counters(100, 10, 100, 0, 990), counters(110, 35, 200, 5000, 90))).toEqual({
    cpu: 25,
    download: 500,
    upload: 0,
    power: 10,
  });
  expect(between(undefined, counters(1, 1, 1, 1, 1))).toEqual({});
});

test('names systems and machines the way people do', () => {
  const pi = readAbout(
    rows(`
host pi
arch aarch64
user 0
NAME="Debian GNU/Linux"
VERSION_ID="13"
ID=debian
debian 13.1
rpi Raspberry Pi reference 2025-10-01
board Raspberry Pi 5 Model B Rev 1.0
threads 4
reboot linux-image-rpi-2712 linux-base `),
  );
  expect(pi).toMatchObject({
    os: 'Raspberry Pi OS',
    osVersion: '13.1',
    model: 'Raspberry Pi 5 Model B',
    shape: 'board',
    arch: 'arm64',
    reboot: 'Kernel update',
  });
  const mini = readAbout(
    rows(
      'host pve\nproxmox pve-manager/9.1.4/abc (running kernel: 6.17)\nID=debian\nNAME="Debian GNU/Linux"\nsys_vendor HP\nproduct_name HP EliteDesk 800 G4 DM\nchassis_type 35',
    ),
  );
  expect(mini).toMatchObject({ os: 'Proxmox VE', osVersion: '9.1.4', model: 'HP EliteDesk 800 G4 DM', shape: 'mini' });
  const nas = readAbout(
    rows('host nas\nsynology_productversion="7.2.2"\nsynology_smallfixnumber="3"\nsynology_model DS923+'),
  );
  expect(nas).toMatchObject({
    os: 'Synology DSM',
    osVersion: '7.2.2 Update 3',
    model: 'Synology DS923+',
    shape: 'nas',
  });
});

test('joins a serial port with its USB device', () => {
  expect(
    readPlugged(
      rows(`
usb 1-1
idVendor 10c4
idProduct ea60
manufacturer ITead
product Sonoff Zigbee 3.0 USB Dongle Plus
usb 1-2
idVendor 1a6e
idProduct 089a
serial /dev/serial/by-id/usb-ITead_Sonoff-if00-port0 /sys/devices/platform/usb1/1-1/1-1:1.0/ttyUSB0`),
    ),
  ).toEqual([
    {
      name: 'ITead Sonoff Zigbee 3.0 USB Dongle Plus',
      id: '10c4:ea60',
      path: '/dev/serial/by-id/usb-ITead_Sonoff-if00-port0',
    },
    { name: 'USB device 1a6e:089a', id: '1a6e:089a' },
  ]);
});

test('reads the health of disks and lets sleeping ones sleep', () => {
  const nvme = {
    model_name: 'Example 990',
    serial_number: 'S1',
    smart_status: { passed: true },
    nvme_smart_health_information_log: {
      critical_warning: 0,
      percentage_used: 7,
      data_units_written: 1000,
      media_errors: 0,
    },
    temperature: { current: 41 },
    power_on_time: { hours: 100 },
  };
  const old = {
    smart_status: { passed: true },
    rotation_rate: 5400,
    ata_smart_attributes: {
      table: [
        { id: 5, name: 'Reallocated_Sector_Ct', value: 100, raw: { value: 8 } },
        { id: 197, name: 'Current_Pending_Sector', value: 100, raw: { value: 2 } },
      ],
    },
  };
  const asleep = { smartctl: { messages: [{ string: 'Device is in STANDBY mode, exit(2)' }] } };
  const text = `@disk nvme0n1\n${JSON.stringify(nvme)}\n@disk sda\n${JSON.stringify(old)}\n@disk sdb\n${JSON.stringify(asleep)}\n@disk sdc\nsudo: a password is required\n`;
  expect(readSmart(text).disks).toEqual([
    {
      disk: 'nvme0n1',
      asleep: false,
      state: 'healthy',
      temperature: 41,
      runtime: 360_000_000,
      lifeLeft: 93,
      written: 512_000_000,
      badSectors: 0,
      model: 'Example 990',
      serial: 'S1',
      type: 'ssd',
    },
    { disk: 'sda', asleep: false, state: 'degraded', problem: '2 sectors cannot be read', badSectors: 10, type: 'hdd' },
    { disk: 'sdb', asleep: true },
  ]);
  expect(readSmart('@missing\n')).toEqual({ missing: true, disks: [] });
});

test.each([
  ['0 4 * * 0', '2027-01-03T03:00:00Z'],
  ['*/15 * * * *', '2027-01-01T12:15:00Z'],
  ['@daily', '2027-01-01T23:00:00Z'],
  ['30 2 1,15 * *', '2027-01-15T01:30:00Z'],
  ['0 0 29 feb *', '2028-02-28T23:00:00Z'],
  ['0 9 * * mon-fri', '2027-01-04T08:00:00Z'],
  ['0 9 13 * fri', '2027-01-08T08:00:00Z'],
])('finds the next run of %s in a zone with an offset', (rule, expected) => {
  expect(new Date(nextRun(rule, Date.UTC(2027, 0, 1, 12, 0), 60)!).toISOString()).toBe(expected.replace('Z', '.000Z'));
});
test('ignores rules it does not understand', () => {
  expect(nextRun('a b c d e', 0, 0)).toBeUndefined();
  expect(spanOf('1w 2d 3h 27min 25.5s')).toBe(604_800_000 + 2 * 86_400_000 + 3 * 3_600_000 + 27 * 60_000 + 25_500);
});

test('lists failed services and cron jobs of people', () => {
  const sections = new Map([
    [
      'failed',
      rows(
        'Id=backup.service\nDescription=Nightly backup\nResult=exit-code\nExecMainStatus=3\nStateChangeTimestamp=Fri 2027-01-01 02:00:05 UTC',
      ),
    ],
    [
      'cron',
      rows(
        'file /etc/crontab\n17 *\t* * *\troot\tcd / && run-parts --report /etc/cron.hourly\nfile /etc/cron.d/e2scrub_all\n30 3 * * 0 root /sbin/e2scrub_all\nuser alex\n0 3 * * * /home/alex/bin/photos.sh --all\n@reboot /home/alex/bin/start.sh',
      ),
    ],
  ]);
  expect(readBroken(sections)).toEqual([
    { unit: 'backup.service', what: 'Nightly backup', why: 'Exit code 3', since: Date.UTC(2027, 0, 1, 2, 0, 5) },
  ]);
  expect(readJobs(sections, { offset: 0, now: Date.UTC(2027, 0, 1), all: false })).toEqual([
    {
      key: 'cron:photos.sh',
      name: 'photos.sh',
      state: 'scheduled',
      enabled: true,
      schedule: '0 3 * * *',
      nextAt: Date.UTC(2027, 0, 1, 3),
    },
  ]);
});

test('adds processes of one program together', () => {
  expect(readTop('  10 alex 12.5 1000 /usr/bin/node\n  11 alex 2.5 500 /usr/bin/node\n  12 root 0.0 100 sshd')).toEqual(
    [
      { name: 'node', user: 'alex', cpu: 15, memory: 1_536_000, processes: 2 },
      { name: 'sshd', user: 'root', cpu: 0, memory: 102_400, processes: 1 },
    ],
  );
});

test('reads a real answer of smartctl', async () => {
  const text = await readFile(new URL('./fixtures/smart-nvme.txt', import.meta.url), 'utf8');
  expect(readSmart(text).disks).toMatchObject([
    {
      disk: 'nvme0n1',
      asleep: false,
      state: 'healthy',
      lifeLeft: 100,
      temperature: 50,
      size: 2147483648,
      type: 'ssd',
      serial: 'NVME0001',
    },
  ]);
});
