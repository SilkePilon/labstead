import { readFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { type BlockList, isIP } from 'node:net';
import { type Config, privateAddresses } from '../config.ts';

export interface Visit {
  ip: string | null;
  origin: string;
  host: string;
  base: string;
  url: string;
  secure: boolean;
  passkeys: boolean;
  home: boolean;
}

const plainIp = (address: string) => {
  const bare = address
    .trim()
    .replace(/^\[(.*)\](:\d+)?$/, '$1')
    .replace(/%.*$/, '')
    .replace(/^::ffff:(?=\d+\.)/i, '');
  return isIP(bare) ? bare : bare.replace(/:\d+$/, '');
};
const inList = (list: BlockList, address: string) => {
  const version = isIP(address);
  return version > 0 && list.check(address, version === 4 ? 'ipv4' : 'ipv6');
};
const first = (value: string | null) => value?.split(',')[0]?.trim() || null;
const loopback = (name: string) =>
  name === 'localhost' || name.endsWith('.localhost') || name === '127.0.0.1' || name === '[::1]';
export const homeName = (name: string) => {
  const bare = name.replace(/^\[|\]$/g, '');
  if (isIP(bare)) return inList(privateAddresses, bare);
  return (
    loopback(name) || !name.includes('.') || /\.(local|lan|home|internal|localdomain|home\.arpa|fritz\.box)$/.test(name)
  );
};
export const gateway = (): string | null => {
  try {
    for (const line of readFileSync('/proc/net/route', 'utf8').split('\n').slice(1)) {
      const [, target, hop] = line.split('\t');
      if (target === '00000000' && hop && hop !== '00000000')
        return hop
          .match(/../g)!
          .reverse()
          .map((part) => Number.parseInt(part, 16))
          .join('.');
    }
  } catch {
    return null;
  }
  return null;
};
const router = gateway();

const forwardHeaders = ['x-forwarded-for', 'x-real-ip', 'cf-connecting-ip', 'true-client-ip', 'x-client-ip'];
const vouched = (headers: Headers) => {
  if (headers.get('sec-fetch-site') !== 'same-origin') return null;
  const from = headers.get('origin') ?? headers.get('referer');
  return from && URL.canParse(from) && /^https?:/.test(from) ? new URL(from) : null;
};

const prefix = (value: string | null) => (value && /^(\/[\w.~-]+)+$/.test(value) ? value : '');
const visits = new WeakMap<Request, Visit>();
export const readVisit = (request: Request, config: Config, peer: string | null): Visit => {
  const { headers } = request;
  const near = peer && plainIp(peer);
  const trusted = near !== null && near !== '' && inList(config.proxies, near);
  const chain = (trusted ? (headers.get('x-forwarded-for') ?? '') : '').split(',').map(plainIp).filter(Boolean);
  const ip = [...chain].reverse().find((address) => !inList(config.proxies, address)) ?? chain[0] ?? near;

  const asked = new URL(request.url);
  const scheme = (trusted && first(headers.get('x-forwarded-proto'))) || asked.protocol.replace(':', '');
  const named = (trusted && first(headers.get('x-forwarded-host'))) || headers.get('host') || asked.host;
  const guess = `${scheme === 'https' ? 'https' : 'http'}://${named}`;
  const own = config.url ? new URL(config.url) : null;
  const plain = URL.canParse(guess) ? new URL(guess) : asked;
  const url = vouched(headers) ?? (own?.host === plain.host ? own : plain);

  const shown = forwardHeaders
    .flatMap((name) => (headers.get(name) ?? '').split(','))
    .map(plainIp)
    .filter(Boolean);
  const home =
    near !== null &&
    near !== router &&
    !process.env.KUBERNETES_SERVICE_HOST &&
    !headers.has('forwarded') &&
    [near, ...shown].every((address) => inList(privateAddresses, address)) &&
    (homeName(url.hostname) || url.host === own?.host);
  const base =
    own?.host === url.host && own.pathname !== '/'
      ? own.pathname
      : trusted
        ? prefix(first(headers.get('x-forwarded-prefix')))
        : '';
  const secure = url.protocol === 'https:' || loopback(url.hostname);
  const visit = {
    ip,
    origin: url.origin,
    host: url.host,
    base,
    url: url.origin + base,
    secure,
    passkeys: secure && !isIP(url.hostname.replace(/^\[|\]$/g, '')),
    home,
  };
  visits.set(request, visit);
  return visit;
};
export const peerOf = (incoming: IncomingMessage | undefined) => incoming?.socket.remoteAddress ?? null;
export const visitOf = (request: Request, config: Config) => visits.get(request) ?? readVisit(request, config, null);

export const sameOrigin = (request: Request, visit: Visit, config: Config) => {
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  const origin = request.headers.get('origin');
  if (!origin) return true;
  if (!URL.canParse(origin)) return false;
  const from = new URL(origin);
  return from.host === visit.host || (config.url !== null && from.origin === new URL(config.url).origin);
};

export const pathIn = (request: Request, { base }: Visit) => {
  const { pathname } = new URL(request.url);
  return base && (pathname === base || pathname.startsWith(`${base}/`)) ? pathname.slice(base.length) || '/' : pathname;
};
