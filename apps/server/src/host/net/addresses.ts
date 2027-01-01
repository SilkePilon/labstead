import { BlockList, isIP } from 'node:net';

const inside = new BlockList();
const ranges: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
  ['::', 127],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
];
for (const [net, prefix] of ranges) inside.addSubnet(net, prefix, isIP(net) === 6 ? 'ipv6' : 'ipv4');

const localEndings = [
  'local',
  'lan',
  'home',
  'internal',
  'intranet',
  'private',
  'localdomain',
  'localhost',
  'home.arpa',
];
const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i;
const translated = /^64:ff9b::/i;

export const bare = (host: string): string =>
  host
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .toLowerCase();

export function isLocalAddress(address: string): boolean {
  const plain = mapped.exec(address)?.[1] ?? address.replace(/%.*$/, '');
  const family = isIP(plain);
  if (family === 0) return false;
  return translated.test(plain) || inside.check(plain, family === 6 ? 'ipv6' : 'ipv4');
}

export function isLocalHost(host: string): boolean {
  if (isIP(host)) return isLocalAddress(host);
  return !host.includes('.') || localEndings.some((ending) => host.endsWith(`.${ending}`));
}

export interface Address {
  scheme: string;
  host: string;
  port: number | undefined;
  path: string;
  user: string;
  password: string;
}

const schemePorts: Record<string, number> = { http: 80, ws: 80, https: 443, wss: 443 };

export function readAddress(text: string, scheme = ''): Address | undefined {
  const trimmed = text.trim();
  const full = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `${scheme || 'any'}://${trimmed}`;
  const bracketed = full.replace(/^([^/]+:\/\/)([0-9a-f]*:[0-9a-f]*:[0-9a-f:]*)($|\/)/i, '$1[$2]$3');
  if (!URL.canParse(bracketed)) return undefined;
  const url = new URL(bracketed);
  const name = url.protocol.slice(0, -1);
  return {
    scheme: name === 'any' ? '' : name,
    host: bare(url.hostname),
    port: url.port ? Number(url.port) : schemePorts[name],
    path: decodeURIComponent(url.pathname),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
  };
}

export const showPlace = (host: string, port: number): string => `${isIP(host) === 6 ? `[${host}]` : host}:${port}`;
