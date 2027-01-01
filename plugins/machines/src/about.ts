import type { About } from './facts.ts';
import { some } from './facts.ts';
import { wordsOf } from './rounds.ts';

const fillers =
  /^(to be filled.*|default string|system (product )?(name|manufacturer|version)|not (specified|applicable)|none|o\.?e\.?m\.?|unknown|0+|x\.x|invalid|type1productconfigid)$/i;
const told = (text: string | undefined) => (text && !fillers.test(text.trim()) ? text.trim() : undefined);

const innerCards =
  /^(lo|docker|br-|veth|cni|flannel|cali|cilium|lxc|lxd|virbr|vmnet|kube|nodelocaldns|podman|fwbr|fwln|fwpr|tap|dummy|ifb|pflog|enc|pfsync|utun|awdl|llw|ap\d|anpi|bridge)/;

export function addressesOf(lines: string[]): { ips: string[]; macs: string[] } {
  const ips: string[] = [];
  const macs: string[] = [];
  let card = '';
  for (const line of lines) {
    const own = /^addr \d+: (\S+)\s+inet6? ([0-9a-f.:]+)/.exec(line);
    if (own) {
      if (!innerCards.test(own[1]!)) ips.push(own[2]!);
      continue;
    }
    if (!line.startsWith('ifconfig ')) continue;
    const text = line.slice(9);
    const named = /^([^\s:]+)[:\s]/.exec(text);
    if (named) card = named[1]!;
    if (innerCards.test(card)) continue;
    const ip = /\binet6? (?:addr:\s*)?([0-9a-f.:]+)/.exec(text)?.[1];
    if (ip) ips.push(ip);
    const mac = /\b(?:ether|HWaddr) ([0-9a-fA-F:]{17})/.exec(text)?.[1];
    if (mac) macs.push(mac.toLowerCase());
  }
  return { ips: ips.filter((ip) => !/^(127\.|::1$|fe80:|169\.254\.)/.test(ip)), macs: [...new Set(macs)] };
}

const chassis: Record<number, NonNullable<About['shape']>> = {
  3: 'desktop',
  4: 'desktop',
  5: 'desktop',
  6: 'desktop',
  7: 'desktop',
  13: 'desktop',
  15: 'desktop',
  16: 'desktop',
  8: 'laptop',
  9: 'laptop',
  10: 'laptop',
  14: 'laptop',
  31: 'laptop',
  32: 'laptop',
  17: 'server',
  23: 'server',
  28: 'server',
  29: 'server',
  34: 'mini',
  35: 'mini',
  36: 'mini',
};
const named: Record<string, NonNullable<About['shape']>> = {
  notebook: 'laptop',
  laptop: 'laptop',
  desktop: 'desktop',
  tower: 'desktop',
  'mini tower': 'desktop',
  'mini pc': 'mini',
  'rack mount chassis': 'server',
  'main server chassis': 'server',
  blade: 'server',
};

function systemOf(words: Map<string, string>): Pick<About, 'os' | 'osVersion' | 'system'> {
  const id = words.get('ID') ?? '';
  const version = words.get('VERSION_ID');
  const pick = (os: string, osVersion: string | undefined, system: string) => ({ os, osVersion, system });
  const proxmox = /pve-manager\/([\d.]+)/.exec(words.get('proxmox') ?? '')?.[1];
  if (proxmox) return pick('Proxmox VE', proxmox, 'proxmox');
  if (words.has('synology_productversion')) {
    const small = words.get('synology_smallfixnumber');
    const update = small && small !== '0' ? ` Update ${small}` : '';
    return pick('Synology DSM', `${words.get('synology_productversion')}${update}`, 'synology');
  }
  if (words.has('unraid')) return pick('Unraid', unraidVersion(words.get('unraid')!), 'unraid');
  if (/truenas/i.test(words.get('truenas') ?? '') || words.has('truenas_scale'))
    return pick('TrueNAS', words.get('truenas')?.replace(/^TrueNAS-(SCALE-)?/i, ''), 'truenas');
  if (words.has('opnsense')) return pick('OPNsense', words.get('opnsense'), 'opnsense');
  if (words.has('pfsense')) return pick('pfSense', words.get('pfsense'), 'pfsense');
  if (words.has('rpi') && /debian|raspbian/.test(id))
    return pick('Raspberry Pi OS', words.get('debian') ?? version, 'debian');
  const exact = id === 'debian' && /^\d/.test(words.get('debian') ?? '') ? words.get('debian') : version;
  const name = (words.get('NAME') ?? '').replace(/ GNU\/Linux$| Linux$/, '') || id;
  return pick(name, exact ?? words.get('BUILD_ID'), id || 'linux');
}
const unraidVersion = (text: string) => /version="?([^"]+)/.exec(text)?.[1] ?? text;

const nas = new Set(['synology', 'unraid', 'truenas', 'openmediavault']);
const routers = new Set(['openwrt', 'opnsense', 'pfsense', 'vyos']);

function modelOf(words: Map<string, string>): string | undefined {
  const board = told(words.get('board'));
  if (board) return board.replace(/ Rev [\d.]+$/, '');
  const synology = told(words.get('synology_model'));
  if (synology) return `Synology ${synology}`;
  const maker = told(words.get('sys_vendor'))
    ?.replace(/,? (inc|corp|corporation|co|ltd|gmbh|international)\b\.?/gi, '')
    .replace(/[,.]+$/, '');
  const product = told(words.get('product_name'));
  if (product) {
    const readable = maker === 'LENOVO' ? (told(words.get('product_version')) ?? product) : product;
    return !maker || readable.toLowerCase().startsWith(maker.toLowerCase().split(' ')[0]!)
      ? readable
      : `${maker} ${readable}`;
  }
  const mainboard = told(words.get('board_name'));
  return mainboard && [told(words.get('board_vendor')), mainboard].filter(Boolean).join(' ');
}

const chipOf = (text: string | undefined) =>
  text
    ?.replace(/\((R|TM|tm)\)/g, '')
    .replace(/\b(CPU|Processor|with Radeon.*|w\/ Radeon.*|\d+-Core)\b/g, '')
    .replace(/@.*$/, '')
    .replace(/\s+/g, ' ')
    .trim();

const archs: Record<string, string> = { x86_64: 'amd64', amd64: 'amd64', aarch64: 'arm64', arm64: 'arm64' };
export const archOf = (text: string) => archs[text] ?? (/^arm/.test(text) ? 'arm' : 'other');

const isOwn = (mac: string) => !/^.[26ae]/.test(mac);
const lasting = (macs: string[], real: boolean) => {
  const own = macs.filter(isOwn);
  return [...new Set(real && own.length > 0 ? own : macs)];
};

const offsetOf = (text: string | undefined) => {
  const [, sign, hours, minutes] = /^([+-])(\d\d)(\d\d)$/.exec(text ?? '') ?? [];
  return hours ? (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) : 0;
};

export function readAbout(lines: string[]): About {
  const words = wordsOf(lines);
  const container = words.get('container');
  const virtual = words.get('virtual');
  const found = addressesOf(lines);
  const cards = lines.flatMap((line) => /^mac \S+ ([0-9a-f:]{17})/i.exec(line)?.[1]?.toLowerCase() ?? []);
  const { os, osVersion, system } = systemOf(words);
  const real = !container && !virtual;
  const shape = nas.has(system)
    ? 'nas'
    : routers.has(system)
      ? 'router'
      : words.has('board') && !words.has('chassis_type')
        ? 'board'
        : (chassis[Number(words.get('chassis_type'))] ?? named[words.get('chassis_name')?.toLowerCase() ?? '']);
  const oldKernel = words.has('oldkernel');
  const packages = words.get('reboot')?.trim();
  return some({
    hostname: (words.get('host') ?? '').split('.')[0]!,
    kernel: words.get('kernel') ?? '',
    arch: archOf(words.get('arch') ?? ''),
    offset: offsetOf(words.get('offset')),
    root: words.get('user') === '0',
    os,
    osVersion,
    system,
    container,
    virtual,
    machineId: words.get('machineid'),
    uuid: container ? undefined : told(words.get('uuid')),
    macs: lasting(cards.length > 0 ? cards : found.macs, real),
    ips: found.ips,
    model: real || words.has('board') ? modelOf(words) : undefined,
    shape: real ? shape : undefined,
    chip: chipOf(words.get('chip')),
    threads: Number(words.get('threads')) || undefined,
    reboot: words.has('reboot') || oldKernel ? rebootReason(packages, oldKernel) : undefined,
  });
}

function rebootReason(packages: string | undefined, oldKernel: boolean): string {
  if (oldKernel || /linux-(image|base|modules)|kernel/.test(packages ?? '')) return 'Kernel update';
  return packages && packages !== 'system' ? `Update of ${packages.split(' ')[0]}` : 'System update';
}
