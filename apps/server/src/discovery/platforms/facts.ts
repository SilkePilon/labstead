import type { Platform, PlatformPart, PluginEntry } from '@labstead/protocol';
import type { Item } from '@labstead/sdk';
import type { App, Match, Part } from '../apps/rules.ts';

type Machine = Item & {
  type?: string;
  host?: string;
  platform?: string;
  memorySize?: number;
  os?: string;
  osVersion?: string;
  state?: string;
};
export interface Home {
  machines: Machine[];
  apps: App[];
  parts: Part[];
  matches: Match[];
  labelOf(kind: string, field: string, value: string): string | undefined;
}
const MOST_PARTS = 4;

const plural = (word: string) => (/s$/.test(word) ? word : `${word}s`);
const common = <T>(list: T[]): T | undefined =>
  [...new Set(list)].sort((a, b) => list.filter((one) => one === b).length - list.filter((one) => one === a).length)[0];

export function numbersOf(platform: Item, { machines, apps, parts, labelOf }: Home): NonNullable<Platform['numbers']> {
  const own = machines.filter((machine) => machine.platform === platform.id);
  const hosts = own.filter(({ host }) => !host || !own.some(({ id }) => id === host));
  const guests = own.filter((machine) => !hosts.includes(machine));
  const pieces = parts.filter((part) => part.platform === platform.id);
  const numbers: NonNullable<Platform['numbers']> = [];
  const add = (value: number, label: string) => value > 0 && numbers.push({ label, value });
  add(hosts.length, hosts.length === 1 ? 'machine' : 'machines');
  if (guests.length) add(guests.length, 'guests');
  else if (pieces.length) {
    const type = common(pieces.map((part) => part.type ?? 'container'))!;
    const word = (labelOf('part', 'type', type) ?? type).toLowerCase();
    add(pieces.length, pieces.length === 1 ? word : plural(word));
  } else add(apps.filter((app) => app.platform === platform.id).length, 'apps');
  const memory = hosts.reduce((sum, { memorySize = 0 }) => sum + memorySize, 0);
  if (memory > 0) numbers.push({ label: 'memory', value: memory, unit: 'bytes' });
  return numbers;
}

interface Role {
  name(cluster: boolean): string;
  fits(entry: PluginEntry): boolean;
}
const gives = (entry: PluginEntry, ...kinds: string[]) => kinds.some((kind) => entry.provides.includes(kind));
const roles: Role[] = [
  { name: () => 'GitOps', fits: (entry) => gives(entry, 'gitops') },
  {
    name: (cluster) => (cluster ? 'Ingress' : 'Reverse proxy'),
    fits: (entry) => entry.group === 'Network' && gives(entry, 'route'),
  },
  { name: () => 'Storage', fits: (entry) => entry.group === 'Storage' || gives(entry, 'pool') },
  { name: () => 'Remote access', fits: (entry) => entry.group === 'Network' && gives(entry, 'vpn') },
  { name: () => 'Smart home', fits: (entry) => gives(entry, 'light', 'scene') },
  { name: () => 'Ad blocking', fits: (entry) => gives(entry, 'adblock') },
  { name: () => 'Media', fits: (entry) => gives(entry, 'stream') },
];

export function partsOf(platform: Item, others: Platform[], home: Home): PlatformPart[] {
  const cluster = (platform as Item & { type?: string }).type === 'cluster';
  const found: PlatformPart[] = others.map(({ name, logo, version }) => ({
    role: 'Platform',
    name,
    logo,
    ...(version ? { version } : {}),
  }));
  const seen = new Set(found.map(({ name }) => name));
  const system = home.machines.find((machine) => machine.platform === platform.id && machine.os);
  if (system?.os && !seen.has(system.os))
    found.push({
      role: 'Operating system',
      name: system.os,
      ...(system.logo ? { logo: system.logo } : {}),
      ...(system.osVersion ? { version: system.osVersion } : {}),
    });
  const used = new Set<string>();
  for (const role of roles) {
    const match = home.matches.find(
      ({ rules, app }) => !used.has(app.id) && app.state !== 'stopped' && role.fits(rules.entry),
    );
    if (!match) continue;
    used.add(match.app.id);
    const logo = match.rules.entry.logo ?? match.app.logo;
    const { version } = match.app;
    found.push({
      role: role.name(cluster),
      name: match.rules.entry.name,
      ...(logo ? { logo } : {}),
      ...(version ? { version } : {}),
    });
  }
  const last = found.filter(({ role }) => role === 'Operating system');
  return [...found.filter((part) => !last.includes(part)), ...last].slice(0, MOST_PARTS);
}
