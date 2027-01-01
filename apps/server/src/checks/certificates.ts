import { isIP } from 'node:net';
import { connect, type PeerCertificate } from 'node:tls';
import type { Core } from '../core.ts';
import { product } from '../product.ts';

const DAY = 86_400_000;
const EVERY = DAY / 2;
const AGAIN = DAY / 24;
const LONGEST = 10_000;
const AT_ONCE = 3;
const MOST = 200;
const SHORT_LIFE = 30 * DAY;

export interface Seen {
  fingerprint: string;
  hosts: string[];
  issuer?: string;
  issuedAt: number;
  expiresAt: number;
}
type Read = (host: string, port: number) => Promise<Seen | null>;

const firstOf = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const seenOf = (certificate: PeerCertificate): Seen | null => {
  if (!certificate.valid_to) return null;
  const names = (certificate.subjectaltname ?? '').split(', ').flatMap((part) => /^DNS:(.+)$/.exec(part)?.[1] ?? []);
  const name = firstOf(certificate.subject?.CN);
  const issuer = firstOf(certificate.issuer?.O) ?? firstOf(certificate.issuer?.CN);
  return {
    fingerprint: certificate.fingerprint256.replaceAll(':', '').toLowerCase(),
    hosts: names.length ? names : name ? [name] : [],
    ...(issuer && { issuer }),
    issuedAt: Date.parse(certificate.valid_from),
    expiresAt: Date.parse(certificate.valid_to),
  };
};
export const readCertificate: Read = (host, port) =>
  new Promise((resolve) => {
    const socket = connect({ host, port, rejectUnauthorized: false, ...(!isIP(host) && { servername: host }) });
    const done = (seen: Seen | null) => {
      clearTimeout(limit);
      resolve(seen);
      socket.destroy();
    };
    const limit = setTimeout(() => done(null), LONGEST);
    socket.on('secureConnect', () => done(seenOf(socket.getPeerCertificate())));
    socket.on('error', () => done(null));
  });

const isHealthy = ({ issuedAt, expiresAt }: Seen) => {
  const life = expiresAt - issuedAt;
  return life < SHORT_LIFE && expiresAt - Date.now() > life / 3;
};

export const createCertificates = (core: Core, read: Read = readCertificate) => {
  const places = new Map<string, { next: number; seen: Seen | null }>();
  let busy = false;
  let shown = '';

  const wanted = () => {
    const found = new Set<string>();
    const add = (address: string | undefined) => {
      if (!address || !URL.canParse(address)) return;
      const { protocol, hostname, port } = new URL(address);
      if (protocol === 'https:' && hostname.includes('.') && !isIP(hostname)) found.add(`${hostname}:${port || 443}`);
    };
    for (const app of core.items.all('app')) add(app.link);
    for (const check of core.items.all('check')) add((check as unknown as { target?: string }).target);
    for (const route of core.items.all('route') as unknown as { host: string; encrypted?: boolean }[])
      if (route.encrypted) add(`https://${route.host}`);
    return new Set([...found].slice(0, MOST));
  };
  const publish = () => {
    const unique = new Map<string, Seen & { asked: string[] }>();
    for (const [place, { seen }] of places) {
      if (!seen || isHealthy(seen)) continue;
      const known = unique.get(seen.fingerprint) ?? { ...seen, asked: [] };
      known.asked.push(place.replace(/:443$/, ''));
      unique.set(seen.fingerprint, known);
    }
    const items = [...unique.values()].map(({ fingerprint, hosts, issuer, issuedAt, expiresAt, asked }) => ({
      ...{
        id: fingerprint,
        name: hosts[0] ?? asked[0]!,
        hosts: hosts.length ? hosts : asked,
        expiresAt,
        issuedAt,
        fingerprint,
      },
      ...(issuer && { issuer }),
    }));
    const text = JSON.stringify(items);
    if (text === shown) return;
    shown = text;
    core.items.apply({
      ...{ plugin: product.id, connection: 'checks', collector: 'certificates', details: false, final: true },
      items: { certificate: items },
    });
  };
  return {
    async work() {
      if (busy) return;
      busy = true;
      try {
        const now = Date.now();
        const list = wanted();
        for (const place of places.keys()) if (!list.has(place)) places.delete(place);
        for (const place of list) if (!places.has(place)) places.set(place, { next: 0, seen: null });
        const due = [...places].filter(([, { next }]) => next <= now);
        const turn = async () => {
          for (let one = due.pop(); one; one = due.pop()) {
            const [place, entry] = one;
            const at = place.lastIndexOf(':');
            const seen = await read(place.slice(0, at), Number(place.slice(at + 1)));
            entry.next = Date.now() + (seen ? EVERY : AGAIN);
            entry.seen = seen ?? entry.seen;
          }
        };
        await Promise.all(Array.from({ length: AT_ONCE }, turn));
        publish();
      } finally {
        busy = false;
      }
    },
  };
};
