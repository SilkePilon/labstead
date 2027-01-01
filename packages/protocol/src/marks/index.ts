import { hostnames, makers } from './makers.ts';
import { kernels, systems } from './systems.ts';

export interface Known {
  name: string;
  logo?: string;
  type?: string;
  os?: string;
  kernel?: string;
  model?: string;
  maker?: string;
  hostnames?: readonly string[];
}
type Rules = readonly [logo: string, pattern: RegExp][];

const first = (rules: Rules, ...texts: (string | undefined)[]) => {
  const low = texts.flatMap((text) => text?.trim().toLowerCase() || []);
  return rules.find(([, pattern]) => low.some((text) => pattern.test(text)))?.[0];
};
const broad = new Set(['debian-linux', 'ubuntu-linux', 'linux', 'fedora']);

export function systemLogo({ os, kernel }: Pick<Known, 'os' | 'kernel'>): string | undefined {
  const own = first(systems, os);
  const below = first(kernels, kernel);
  return !own || (below && broad.has(own)) ? (below ?? own) : own;
}
export function makerLogo({ type, model, maker, name, hostnames: names = [] }: Known): string | undefined {
  const made = /^(?:private|unknown|random|locally)/i.test(maker ?? '') ? undefined : maker;
  const told = first(makers, made, model);
  if (told || model || made || type === 'virtual' || type === 'container') return told;
  return first(hostnames, name, ...names);
}

const family: Record<string, string> = {
  unifi: 'ubiquiti',
  'microsoft-windows': 'microsoft',
  'synology-dsm': 'synology',
  'ugreen-nas': 'ugreen',
  steam: 'steamdeck',
};
export function marksOf(machine: Known): { main?: string; badge?: string } {
  const main = machine.logo ?? systemLogo(machine);
  const maker = makerLogo(machine);
  if (!main) return maker ? { main: maker } : {};
  return maker && maker !== main && family[main] !== maker ? { main, badge: maker } : { main };
}
const words = new Set(
  'asrock-rack buffalo cisco d-link denon draytek fronius hpe lenovo mercusys supermicro tenda toshiba'.split(' '),
);
const small = new Set(
  (
    'acer bose epson honor ikea imou intel lg lifx netgear nokia omada oppo panasonic philipshue ring roku samsung ' +
    'siemens sonos sony synology tado vivo wyze'
  ).split(' '),
);
export const badgeShape = (logo: string | undefined): 'word' | 'small-word' | undefined =>
  !logo ? undefined : words.has(logo) ? 'word' : small.has(logo) ? 'small-word' : undefined;
export const everyMark = [...new Set([...systems, ...kernels, ...makers, ...hostnames].map(([logo]) => logo))].sort();
