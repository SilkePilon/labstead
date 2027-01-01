import { readdir, readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { readCheck } from '../src/answer.ts';
import { driverOf } from '../src/drivers/index.ts';

const folder = new URL('./fixtures/', import.meta.url);
const recorded = async (name: string) => {
  const checked = readCheck(await readFile(new URL(`${name}.txt`, folder), 'utf8'));
  if (checked === 'same') throw new Error('The fixture has no answer');
  return checked;
};

test('every recorded answer is readable', async () => {
  for (const file of await readdir(folder)) {
    const { pending, stamp } = await recorded(file.replace('.txt', ''));
    expect(stamp, file).not.toBe('');
    for (const { packages } of Object.values(pending))
      for (const one of packages)
        expect(one, file).toMatchObject({ name: expect.any(String), available: expect.stringMatching(/\d/) });
  }
});

test('reads apt with sizes and security fixes', async () => {
  const { system, pending } = await recorded('debian-13');
  expect(system).toMatchObject({ id: 'debian', name: 'Debian', version: '13.5', host: 'mini', root: true });
  const { packages, download, held, allowed, problem } = pending.apt!;
  expect(packages).toHaveLength(30);
  expect(packages.filter(({ security }) => security)).toHaveLength(21);
  expect(packages[0]).toEqual({
    name: 'libc6',
    installed: '2.41-12+deb13u3',
    available: '2.41-12+deb13u6',
    security: true,
    size: undefined,
  });
  expect([download, held, allowed, problem]).toEqual([0, [], true, undefined]);
});

test('reads pacman without touching its own lists', async () => {
  const { system, pending } = await recorded('arch');
  expect(system).toMatchObject({ id: 'arch', name: 'Arch' });
  const { packages, download } = pending.pacman!;
  expect(packages).toHaveLength(15);
  expect(packages.every(({ installed, size }) => installed !== undefined && size! > 0)).toBe(true);
  expect(download).toBeGreaterThan(30e6);
});

test('reads apk', async () => {
  const { system, pending } = await recorded('alpine');
  expect(system).toMatchObject({ id: 'alpine', version: '3.25.1' });
  expect(pending.apk!.packages.length).toBeGreaterThan(0);
  expect(pending.apk!.packages[0]!.installed).toMatch(/-r\d+$/);
});

const say = (id: string, lines: string[]) => {
  const read = driverOf(id)!.progress!();
  return lines.map((line) => read(line));
};

test('turns the output of apt into progress and errors', () => {
  expect(
    say('apt', [
      'dlstatus:1:50:Retrieving file 1 of 2',
      'pmstatus:libc6:50:Unpacking libc6 (amd64)',
      'pmstatus:libc6:amd64:100:Installed libc6:amd64 (amd64)',
      'pmerror:foo:60:trying to overwrite /usr/bin/foo',
      'E: Could not get lock',
      'Setting up foo',
    ]),
  ).toEqual([
    { step: 'Downloading…', done: 15 },
    { step: 'Installing…', done: 65 },
    { step: 'Installing…', done: 100 },
    { error: 'trying to overwrite /usr/bin/foo' },
    { error: 'Could not get lock' },
    undefined,
  ]);
});

test('counts the packages of pacman', () => {
  expect(
    say('pacman', [
      'Packages (2) base-3-4  glibc-2.44-1',
      ' base-3-4-any downloading...',
      'upgrading glibc...',
      'error: failed to commit transaction (not enough free disk space)',
    ]),
  ).toEqual([
    undefined,
    { step: 'Downloading…', done: 20 },
    { step: 'Installing…', done: 67.5 },
    { error: 'failed to commit transaction (not enough free disk space)' },
  ]);
});

test('reads fwupd, rpi-eeprom-update and bootc', () => {
  const fwupd = {
    Devices: [
      {
        Name: 'System Firmware',
        Version: '1.10',
        Flags: ['internal', 'updatable', 'needs-reboot'],
        Releases: [{ Version: '1.12', Urgency: 'high', Size: 9000, Issues: ['CVE-2026-0001'] }],
      },
    ],
  };
  expect(driverOf('fwupd')!.read(`\n=updates\n${JSON.stringify(fwupd)}\n=end\n`)).toEqual({
    packages: [{ name: 'System Firmware', installed: '1.10', available: '1.12', size: 9000, security: true }],
    download: 9000,
    severity: 'high',
    reboot: true,
  });
  const eeprom = `
=told
BOOTLOADER: update available
   CURRENT: Mon 23 Sep 13:02:56 UTC 2024 (1727096576)
    LATEST: Thu 8 May 14:13:17 UTC 2025 (1746713597)
   RELEASE: default (/lib/firmware/raspberrypi/bootloader-2712/default)
=end
`;
  expect(driverOf('eeprom')!.read(eeprom)).toEqual({
    packages: [],
    installed: '2024-09-23',
    available: '2025-05-08',
    reboot: true,
  });
  const image = (version: string, imageDigest: string) => ({
    image: { image: 'quay.io/example/os', transport: 'registry' },
    version,
    imageDigest,
  });
  const status = {
    status: { booted: { image: image('44.1', 'sha256:a'), cachedUpdate: image('44.2', 'sha256:b') }, staged: null },
  };
  expect(driverOf('bootc')!.read(`\n=status\n${JSON.stringify(status)}\n=end\n`)).toEqual({
    packages: [],
    installed: '44.1',
    available: '44.2',
    reboot: true,
  });
});

test('reads dnf5 with advisories', async () => {
  const { system, pending } = await recorded('fedora-45');
  expect(system).toMatchObject({ id: 'fedora', name: 'Fedora', version: '45' });
  const { packages, severity, fixes, download } = pending.dnf!;
  expect(packages).toHaveLength(48);
  expect([severity, fixes]).toEqual(['high', 14]);
  expect(packages.every(({ size }) => size! > 0)).toBe(true);
  expect(download).toBe(packages.reduce((total, { size }) => total + size!, 0));
  expect(packages.filter(({ security }) => security).length).toBeGreaterThan(10);
});

test('reads the plan of zypper on Tumbleweed', async () => {
  const { system, pending } = await recorded('tumbleweed');
  expect(system).toMatchObject({ id: 'opensuse-tumbleweed', name: 'openSUSE Tumbleweed' });
  expect(pending.zypper!.packages).toHaveLength(10);
  expect(pending.zypper!.packages.filter(({ installed }) => installed === undefined)).toHaveLength(5);
  expect(pending.zypper!.download).toBe(13103866);
});

test('reads an image system with the size of the download', async () => {
  const { pending } = await recorded('coreos');
  expect(pending['rpm-ostree']).toMatchObject({
    installed: '45.20261118.3.1',
    available: '45.20261201.3.2',
    download: 918431839,
    reboot: true,
  });
  expect(pending.bootc).toBeUndefined();
});

test('reads packages and patches of FreeBSD', async () => {
  const { pending } = await recorded('freebsd-14');
  expect(pending.pkg!.packages).toHaveLength(10);
  expect(pending.pkg!.packages[0]).toMatchObject({ name: 'brotli', installed: '1.2.0,1' });
  expect(pending['freebsd-update']).toMatchObject({
    installed: '14.4-RELEASE',
    available: '14.4-RELEASE-p14',
    reboot: true,
  });
});
