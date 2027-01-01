import { isIP } from 'node:net';
import type { app as appKind, Item } from '@labstead/sdk';
import { privateAddresses } from '../config.ts';
import { Problem } from '../problem.ts';
import type { Target, Way } from './probe.ts';

const securePorts = new Set([443, 4443, 5001, 8006, 8443, 9443, 10443]);
export const silentPorts = new Set([
  21, 22, 25, 53, 110, 139, 143, 389, 445, 465, 587, 636, 853, 993, 995, 1194, 1433, 1883, 2049, 3306, 3478, 4222, 5222,
  5432, 5433, 5672, 6379, 6881, 8883, 9092, 11211, 25565, 27017, 51413, 51820,
]);

export const textOf = ({ way, host, port, path }: Target) => {
  const place = host.includes(':') ? `[${host}]` : host;
  if (way === 'tcp') return `tcp://${place}:${port}`;
  return `${way}://${place}${port === (way === 'https' ? 443 : 80) ? '' : `:${port}`}${path === '/' ? '' : path}`;
};
export const parse = (text: string): Target | undefined => {
  if (!/^(https?|tcp):\/\//i.test(text) || !URL.canParse(text)) return undefined;
  const { protocol, hostname, port, pathname, search } = new URL(text);
  const way = protocol.slice(0, -1) as Way;
  const number = Number(port) || (way === 'https' ? 443 : way === 'http' ? 80 : 0);
  if (!hostname || !number) return undefined;
  return { way, host: hostname.replace(/^\[|\]$/g, ''), port: number, path: way === 'tcp' ? '/' : pathname + search };
};

const placeOf = (address: string) => {
  const bare = address.replace(/^\w+:\/\//, '').replace(/\/.*$/, '');
  const [, host, port] = /^\[?([^\]]+?)\]?:(\d{1,5})$/.exec(bare) ?? [];
  return host && Number(port) > 0 && Number(port) < 65_536 ? { host, port: Number(port) } : undefined;
};
const waysOf = (port: number): Way[] =>
  silentPorts.has(port) ? ['tcp'] : securePorts.has(port) ? ['https', 'http', 'tcp'] : ['http', 'https', 'tcp'];
const spread = (address: string): Target[] => {
  const exact = parse(address);
  if (exact) return [exact];
  const place = placeOf(address);
  return place ? waysOf(place.port).map((way) => ({ ...place, way, path: '/' })) : [];
};

export const targetsOf = (app: Pick<Item<typeof appKind>, 'addresses' | 'link'>): Target[] => {
  const all = [...(app.addresses ?? []).slice(0, 8).flatMap(spread), ...(app.link ? spread(app.link) : [])];
  const unique = new Map(all.map((target) => [textOf(target), target]));
  const list = [...unique.values()];
  return [...list.filter(({ way }) => way !== 'tcp'), ...list.filter(({ way }) => way === 'tcp')];
};
export const checkTarget = (text: string): Target[] => {
  const found = spread(text.trim());
  if (!found.length) throw new Problem(422, 'target', 'Use an address like https://example.com or example.com:5432');
  return found;
};

export const isPrivate = (address: string) => privateAddresses.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4');
export const behindProxy = ({ host }: Target) => !isIP(host) && host.includes('.') && !/\.svc(\.|$)/.test(host);
