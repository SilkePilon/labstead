import type { GuestType } from './places.ts';
import type { Config } from './shapes.ts';

const MAC = /\b(?:[0-9A-F]{2}:){5}[0-9A-F]{2}\b/gi;
const DISK = /^(?:scsi|virtio|sata|ide)\d+$|^(?:rootfs|mp\d+)$/;
const units = { K: 2 ** 10, M: 2 ** 20, G: 2 ** 30, T: 2 ** 40 } as const;
const LONGEST_NOTE = 2000;

const textOf = (config: Config, key: string) => String(config[key] ?? '');

export const macsOf = (config: Config): string[] =>
  Object.keys(config)
    .filter((key) => /^net\d+$/.test(key))
    .flatMap((key) => textOf(config, key).match(MAC) ?? []);

export const uuidOf = (config: Config) => /(?:^|,)uuid=([0-9a-f-]{36})/i.exec(textOf(config, 'smbios1'))?.[1];

export const hasAgent = (config: Config) => /^(?:1|enabled=1)\b|,enabled=1\b/.test(textOf(config, 'agent'));

export const hasSerial = (config: Config) => Object.keys(config).some((key) => /^serial\d$/.test(key));

export const coresOf = (config: Config): number | undefined => {
  const cores = Number(config.cores ?? 0);
  return cores > 0 ? cores * Number(config.sockets ?? 1) : undefined;
};

export function sizeOf(text: string): number | undefined {
  const [, amount, unit] = /(?:^|,)size=(\d+(?:\.\d+)?)([KMGT]?)/.exec(text) ?? [];
  if (!amount) return undefined;
  return Number(amount) * (unit ? units[unit as keyof typeof units] : 1);
}

export interface GuestDisk {
  id: string;
  storage: string;
  size?: number;
  path: string;
}
export function disksOf(config: Config, type: GuestType): GuestDisk[] {
  return Object.keys(config)
    .filter((key) => DISK.test(key) && !/media=cdrom/.test(textOf(config, key)))
    .flatMap((key) => {
      const text = textOf(config, key);
      const [source = ''] = text.split(',');
      if (!source.includes(':')) return [];
      const inside = /(?:^|,)mp=([^,]+)/.exec(text)?.[1];
      return [
        {
          id: key,
          storage: source.split(':')[0]!,
          size: sizeOf(text),
          path: key === 'rootfs' ? '/' : (inside ?? (type === 'lxc' ? key : source)),
        },
      ];
    })
    .sort((a, b) => Number(b.id === 'rootfs') - Number(a.id === 'rootfs'));
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };
export function notesOf(config: Config): string | undefined {
  const plain = textOf(config, 'description')
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>|<\/(?:p|div|h\d|li)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/&(#39|\w+);/g, (whole, name: string) => entities[name] ?? whole)
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n[\s]*\n ?/g, '\n\n')
    .trim();
  return plain === '' ? undefined : plain.slice(0, LONGEST_NOTE);
}

const names: Record<string, string> = {
  almalinux: 'AlmaLinux',
  alpine: 'Alpine Linux',
  archlinux: 'Arch Linux',
  centos: 'CentOS',
  debian: 'Debian',
  devuan: 'Devuan',
  fedora: 'Fedora',
  gentoo: 'Gentoo',
  nixos: 'NixOS',
  opensuse: 'openSUSE',
  ubuntu: 'Ubuntu',
  win10: 'Windows 10 or Server 2016',
  win11: 'Windows 11 or Server 2022',
  win8: 'Windows 8 or Server 2012',
  win7: 'Windows 7 or Server 2008',
};
export const systemOf = (config: Config): string | undefined => names[textOf(config, 'ostype')];
export const isWindows = (config: Config) => /^w(in|2k|xp|vista)/.test(textOf(config, 'ostype'));
