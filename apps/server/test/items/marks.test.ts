import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { everyMark, makerLogo, marksOf, systemLogo } from '@labstead/protocol/marks';
import { describe, expect, it } from 'vitest';

const logos = join(import.meta.dirname, '../../../web/public/logos');

describe('The logo of a machine', () => {
  it.each([
    ['Debian GNU/Linux 13 (trixie)', undefined, 'debian-linux'],
    ['Debian', '6.18.65+rpt-rpi-2712', 'raspberry-pi'],
    ['Ubuntu', '6.8.0-1018-raspi', 'raspberry-pi'],
    ['Debian', '6.14.8-2-pve', 'proxmox'],
    ['Fedora Linux 44 (Server Edition)', '7.3.9-200.fc44.x86_64', 'fedora'],
    ['Proxmox VE', '6.14.8-2-pve', 'proxmox'],
    ['Synology DSM', undefined, 'synology-dsm'],
    ['Arch Linux', undefined, 'arch-linux'],
    ['Arch Linux ARM', undefined, 'arch-linux'],
    ['openSUSE Tumbleweed', undefined, 'opensuse'],
    ['SUSE Linux Enterprise Server', undefined, 'suse'],
    ['Red Hat Enterprise Linux', undefined, 'redhat-linux'],
    ['Rocky Linux', undefined, 'rocky-linux'],
    ['Talos (v1.12.0)', undefined, 'talos'],
    ['Flatcar Container Linux by Kinvolk', undefined, 'flatcar'],
    ['Pop!_OS 24.04 LTS', undefined, 'popos'],
    ['Linux Mint 22', undefined, 'linux-mint'],
    ['Windows 11 Pro', undefined, 'microsoft-windows'],
    ['Microsoft Windows Server 2025', undefined, 'microsoft-windows'],
    ['macOS', undefined, 'apple'],
    ['iPadOS', undefined, 'apple'],
    ['FreeBSD', undefined, 'freebsd'],
    ['RouterOS', undefined, 'mikrotik'],
    ['FRITZ!OS', undefined, 'fritzbox'],
    ['TrueNAS SCALE', undefined, 'truenas'],
    ['Something Linux', undefined, 'linux'],
    [undefined, '6.12.5-talos', 'talos'],
    [undefined, undefined, undefined],
    ['Plan 9', undefined, undefined],
  ])('system %s with kernel %s is %s', (os, kernel, logo) =>
    expect(systemLogo({ ...(os && { os }), ...(kernel && { kernel }) })).toBe(logo),
  );

  it.each([
    [{ model: 'HP EliteDesk 800 G6 Desktop Mini PC' }, 'hp'],
    [{ model: 'ProLiant MicroServer Gen10' }, 'hpe'],
    [{ model: 'Hewlett-Packard HP ProDesk 600' }, 'hp'],
    [{ model: 'Dell Inc. OptiPlex 7060' }, 'dell'],
    [{ model: 'ThinkCentre M920q' }, 'lenovo'],
    [{ model: 'Micro-Star International MS-7C95' }, 'msi'],
    [{ model: 'Raspberry Pi 5 Model B Rev 1.0' }, 'raspberry-pi'],
    [{ model: 'Synology DS923+' }, 'synology'],
    [{ model: 'Intel NUC11TNHi5' }, 'intel'],
    [{ model: 'Mac mini (M4)' }, 'apple'],
    [{ model: 'Steam Deck' }, 'steamdeck'],
    [{ model: 'Beelink SER5' }, undefined],
    [{ model: 'To Be Filled By O.E.M.', name: 'dell-1' }, undefined],
    [{ maker: 'Ubiquiti Inc' }, 'ubiquiti'],
    [{ maker: 'Espressif Inc.' }, 'espressif'],
    [{ maker: 'AVM Audiovisuelles Marketing' }, 'fritzbox'],
    [{ name: 'raspberrypi-5-8gb-1' }, 'raspberry-pi'],
    [{ name: 'hp-elitedesk-800-g6-i5' }, 'hp'],
    [{ name: 'dell-vm', type: 'virtual' }, undefined],
    [{ maker: 'Signify B.V.' }, 'philipshue'],
    [{ maker: 'Sony Interactive Entertainment Inc.' }, 'playstation'],
    [{ maker: 'Google, Inc.' }, 'google'],
    [{ maker: 'Amazon Technologies Inc.' }, 'amazon'],
    [{ maker: 'Amazon EC2' }, 'amazon-web-services'],
    [{ maker: 'Google', model: 'Google Compute Engine' }, 'google-cloud'],
    [{ maker: 'ASUSTeK COMPUTER INC.', model: 'NUC14RVH' }, 'asus'],
    [{ maker: 'Hangzhou Hikvision Digital Technology Co.,Ltd.' }, 'hikvision'],
    [{ maker: 'Private', name: 'Pixel-9' }, 'google'],
    [{ name: 'Galaxy-S25' }, 'samsung'],
    [{ name: 'BRW0123456789AB' }, 'brother'],
    [{ name: 'NPI0A1B2C' }, 'hp'],
    [{ name: 'esp32-hallway' }, 'espressif'],
    [{ maker: 'Shenzhen Example Technology' }, undefined],
    [{ name: 'shopping' }, undefined],
    [{ name: 'pineapple' }, undefined],
    [{ name: 'server' }, undefined],
  ])('maker of %o is %s', (machine, logo) => expect(makerLogo({ name: 'server', ...machine })).toBe(logo));

  it('shows the system, with the maker as a badge only when that says more', () => {
    const fedora = { os: 'Fedora', name: 'hp-elitedesk-1' };
    expect(marksOf(fedora)).toEqual({ main: 'fedora', badge: 'hp' });
    expect(marksOf({ os: 'Debian', kernel: '6.18+rpt-rpi-2712', name: 'pi' })).toEqual({ main: 'raspberry-pi' });
    expect(marksOf({ name: 'nas', os: 'Synology DSM', model: 'Synology DS923+' })).toEqual({ main: 'synology-dsm' });
    expect(marksOf({ ...fedora, logo: 'own' })).toEqual({ main: 'own', badge: 'hp' });
    expect(marksOf({ name: 'x', model: 'Dell OptiPlex' })).toEqual({ main: 'dell' });
    expect(marksOf({ name: 'x' })).toEqual({});
  });
  it('has a picture for every one of them', () => {
    const files = new Set(readdirSync(logos).map((file) => file.replace(/\.\w+$/, '')));
    expect(existsSync(logos) && everyMark.filter((logo) => !files.has(logo))).toEqual([]);
  });
});
