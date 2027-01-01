import { describe, expect, it } from 'vitest';
import { isSecurity, parseChangelog } from '../src/changelog.ts';
import { healthOf, isOn } from '../src/disks.ts';
import { eventOf } from '../src/events.ts';
import { coresOf, disksOf, hasAgent, macsOf, notesOf, sizeOf, uuidOf } from '../src/guest-config.ts';
import { frameFor, spread } from '../src/history.ts';
import { everyOf } from '../src/jobs.ts';
import { readGuestLine, readJournal } from '../src/logs.ts';
import { layoutOf, scanOf } from '../src/pools.ts';
import { hasRight } from '../src/rights.ts';
import { readSensors } from '../src/sensors.ts';
import { changedConfig, setupOf } from '../src/setup.ts';
import { readCheck } from '../src/updates.ts';
import { compareVersions, newestKernel } from '../src/versions.ts';

const GIB = 2 ** 30;

describe('guest configuration', () => {
  const config = {
    net0: 'virtio=BC:24:11:00:00:01,bridge=vmbr0,firewall=1',
    net1: 'name=eth1,bridge=vmbr0,hwaddr=BC:24:11:00:00:02,ip=dhcp',
    smbios1: 'uuid=11111111-2222-3333-4444-555555555555',
    agent: 'enabled=1,fstrim_cloned_disks=1',
    cores: 2,
    sockets: 2,
    scsi0: 'local-lvm:vm-100-disk-0,iothread=1,size=32G',
    ide2: 'local:iso/debian.iso,media=cdrom,size=600M',
    efidisk0: 'local-lvm:vm-100-disk-1,size=4M',
  };

  it('finds what identifies a guest', () => {
    expect(macsOf(config)).toEqual(['BC:24:11:00:00:01', 'BC:24:11:00:00:02']);
    expect(uuidOf(config)).toBe('11111111-2222-3333-4444-555555555555');
  });
  it('reads the agent switch in both spellings', () => {
    expect([hasAgent(config), hasAgent({ agent: '1' }), hasAgent({ agent: '0' }), hasAgent({})]).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
  it('lists disks without discs and firmware', () => {
    expect(disksOf(config, 'qemu').map(({ id, size }) => [id, size])).toEqual([['scsi0', 32 * GIB]]);
  });
  it('reads sizes and cores', () => {
    expect([sizeOf('a,size=512M'), sizeOf('a'), coresOf(config), coresOf({})]).toEqual([
      512 * 2 ** 20,
      undefined,
      4,
      undefined,
    ]);
  });
  it('turns notes of install scripts into plain text', () => {
    const description =
      "<div align='center'><a href='https://example.com'><img src='x.png'/></a><h2>Adguard LXC</h2><p>Made &amp; tested</p></div>";
    expect(notesOf({ description })).toBe('Adguard LXC\nMade & tested');
    expect(notesOf({ description: '' })).toBeUndefined();
  });
});

describe('setup', () => {
  it('reads and changes a container', () => {
    const config = { memory: 512, cores: 1, onboot: 1, rootfs: 'local-lvm:vm-200-disk-0,size=8G' };
    const setup = setupOf(config, 'lxc');
    expect(setup).toMatchObject({ memory: 512 * 2 ** 20, cpu: 1, restart: 'always' });
    const disk = disksOf(config, 'lxc')[0]!;
    expect(changedConfig(config, { config: { memory: 1024 }, grow: [{ disk, size: 16 }] })).toMatchObject({
      memory: 1024,
      rootfs: 'local-lvm:vm-200-disk-0,size=16G',
    });
  });
});

describe('disks and pools', () => {
  it('reads an NVMe disk', () => {
    const text = [
      'SMART/Health Information (NVMe Log 0x02)',
      'Temperature:                        38 Celsius',
      'Percentage Used:                    7%',
      'Data Units Written:                 5,584,952 [2.85 TB]',
      'Power On Hours:                     1,234',
    ].join('\n');
    expect(healthOf({ devpath: '/dev/nvme0n1' }, { health: 'PASSED', text, wearout: 93 })).toEqual({
      state: 'healthy',
      temperature: 38,
      runtime: 1234 * 3_600_000,
      written: 5_584_952 * 512_000,
      lifeLeft: 93,
    });
  });
  it('sees bad sectors and failed checks', () => {
    const attributes = [
      { id: '  5', name: 'Reallocated_Sector_Ct', raw: '8' },
      { id: '194', name: 'Temperature_Celsius', raw: '35 (Min/Max 20/45)' },
    ];
    expect(healthOf({ devpath: '/dev/sda' }, { health: 'PASSED', attributes })).toMatchObject({
      state: 'degraded',
      problem: '8 bad sectors',
      temperature: 35,
    });
    expect(healthOf({ devpath: '/dev/sda' }, { health: 'FAILED!' }).state).toBe('failed');
  });
  it('finds the disk of a pool member by path, serial number or world wide name', () => {
    const disk = { devpath: '/dev/sda', serial: 'WD-1', wwn: '0x5000c500aaaa' };
    const paths = [
      '/dev/sda',
      '/dev/sda3',
      '/dev/disk/by-id/ata-WDC_X_WD-1-part3',
      '/dev/disk/by-id/wwn-0x5000c500aaaa',
    ];
    expect(paths.map((path) => isOn(disk, path))).toEqual([true, true, true, true]);
    expect(['/dev/sdaa', '/dev/disk/by-id/ata-WDC_X_WD-12'].map((path) => isOn(disk, path))).toEqual([false, false]);
  });
  it('names the layout of a pool', () => {
    expect(layoutOf([{ name: 'mirror-0' }, { name: 'mirror-1' }, { name: 'cache' }])).toBe('2 × Mirror');
    expect(layoutOf([{ name: 'raidz2-0' }])).toBe('RAIDZ2');
    expect(layoutOf([{ name: '/dev/sda3' }])).toBe('Single disk');
  });
  it('reads the last scrub in the time zone of the node', () => {
    const scan = 'scrub repaired 0B in 00:05:10 with 0 errors on Sun Dec 13 00:29:11 2026';
    expect(scanOf(scan, 3_600_000).checkedAt).toBe(Date.UTC(2026, 11, 12, 23, 29, 11));
    expect(scanOf('resilver in progress since Sun Dec 13 00:29:11 2026 1.2T scanned, 45.67% done')).toEqual({
      resilver: true,
      progress: 45.67,
    });
  });
});

describe('updates', () => {
  it('orders versions like Debian', () => {
    const sorted = ['6.17.10-1', '6.17.4-2', '9.0.0~11', '9.0.0', '6.17.4-10'].sort(compareVersions);
    expect(sorted).toEqual(['6.17.4-2', '6.17.4-10', '6.17.10-1', '9.0.0~11', '9.0.0']);
  });
  it('finds the newest installed kernel', () => {
    const packages = ['6.17.4-1', '6.17.13-2', '6.14.11-4'].map((release) => ({
      Package: `proxmox-kernel-${release}-pve-signed`,
      OldVersion: '1',
    }));
    expect(newestKernel([...packages, { Package: 'proxmox-kernel-6.18.1-1-pve' }])).toBe('6.17.13-2-pve');
  });
  it('reads a changelog up to the installed version', () => {
    const text = [
      'openssl (3.5.4-1~deb13u2) trixie-security; urgency=medium',
      '',
      '  * CVE-2026-0001 (out of bounds read)',
      '',
      ' -- Someone <someone@example.com>  Mon, 01 Dec 2026 10:00:00 +0100',
      '',
      'openssl (3.5.4-1~deb13u1) trixie; urgency=medium',
      '',
      '  * Old change',
    ].join('\n');
    const entries = parseChangelog(text, '3.5.4-1~deb13u1');
    expect(entries.map(({ version }) => version)).toEqual(['3.5.4-1~deb13u2']);
    expect(entries.every(isSecurity)).toBe(true);
    expect(entries[0]!.changes).toBe('* CVE-2026-0001 (out of bounds read)');
  });
  it('reads the result of the upgrade check', () => {
    expect(readCheck('PASS: fine\n\u001b[31mFAIL: 1 running guest\u001b[0m\nWARN: old microcode')).toEqual([
      { name: 'Must be solved first', value: '1 running guest', result: 'stop' },
      { name: 'Warning', value: 'old microcode', result: 'look' },
    ]);
  });
});

describe('history', () => {
  const now = Date.UTC(2027, 0, 1);
  const hours = (count: number) => now - count * 3_600_000;
  it('takes the smallest frame that covers the period', () => {
    expect(
      [hours(1), hours(20), hours(100), hours(600), hours(4000)].map((from) => frameFor(from, now, '9.2')),
    ).toEqual(['hour', 'day', 'week', 'month', 'year']);
    expect([frameFor(0, now, '9.2'), frameFor(0, now, '8.4')]).toEqual(['decade', 'year']);
  });
  it('takes the mean of points in one step', () => {
    expect(
      spread(
        [
          [0, 1],
          [10, 3],
          [120, 5],
        ],
        60,
      ),
    ).toEqual([
      [0, 2],
      [120, 5],
    ]);
  });
});

describe('logs, sensors, events, rights', () => {
  it('reads lines of the journal', () => {
    const now = Date.UTC(2027, 0, 1, 4);
    expect(readJournal('Jan 01 04:50:29 pve pvedaemon[1234]: starting task failed', 3_600_000, now)).toEqual({
      time: Date.UTC(2027, 0, 1, 3, 50, 29),
      from: 'pvedaemon',
      text: 'starting task failed',
      level: 'error',
    });
    expect(readJournal('Dec 31 23:59:59 pve kernel: usb: hello', 0, now).time).toBe(Date.UTC(2026, 11, 31, 23, 59, 59));
    expect(readJournal('Jan  1 04:10:30 dns daemon.err init: gone', 0, now)).toEqual({
      time: Date.UTC(2027, 0, 1, 4, 10, 30),
      from: 'init',
      text: 'gone',
      level: 'error',
    });
    expect(readGuestLine('2027-01-01T04:00:00+0100 media sshd[1]: hi')).toMatchObject({
      time: Date.UTC(2027, 0, 1, 3),
      text: 'hi',
    });
  });
  it('takes the hottest sensor and the fastest fan', () => {
    expect(readSensors('temp 45000\ntemp 61000\nfan 0\nfan 1200\n')).toEqual({ temperature: 61, fan: 1200 });
    expect(readSensors('')).toEqual({});
  });
  it('only tells about tasks that matter', () => {
    const task = {
      upid: 'UPID:x',
      node: 'pve',
      id: '100',
      starttime: 1_800_000_000,
      endtime: 1_800_000_001,
      user: 'a',
    };
    expect(eventOf({ ...task, type: 'vzdump', status: 'job errors' })).toBeUndefined();
    expect(eventOf({ ...task, type: 'vncproxy', status: 'OK' })).toBeUndefined();
    expect(eventOf({ ...task, type: 'qmstart', status: 'start failed' })).toMatchObject({
      level: 'look',
      reason: 'start failed',
    });
    expect(eventOf({ ...task, type: 'qmstart', status: 'WARNINGS: 1' })?.level).toBe('info');
  });
  it('looks up rights on the nearest path', () => {
    const rights = { '/': { 'Sys.Audit': 1 }, '/vms/100': { 'VM.Audit': 1 } };
    expect([hasRight(rights, '/nodes/pve', 'Sys.Audit'), hasRight(rights, '/vms/100', 'Sys.Audit')]).toEqual([
      true,
      false,
    ]);
  });
  it('reads fixed intervals', () => {
    expect([everyOf('*/15'), everyOf('hourly'), everyOf('mon..fri 02:00')]).toEqual([900_000, 3_600_000, undefined]);
  });
});
