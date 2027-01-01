import { type Draft, type device, HostError, type route } from '@labstead/sdk';
import type { Any, Row } from '../../_arr/api.ts';
import { deviceType, filled, futureOf, momentOf, splitRoutes, systemName } from '../../_mesh/device.ts';
import { placesOf } from '../../_mesh/places.ts';
import { ratesOf } from '../../_mesh/traffic.ts';

const MARK = '--labstead--';
const MOST_PINGS = 8;
const prepare = `PATH="$PATH:/usr/local/bin:/usr/sbin:/Applications/Tailscale.app/Contents/MacOS"
command -v tailscale >/dev/null 2>&1 || exit 127
set --
for place in /var/run/tailscale/tailscaled.sock /tmp/tailscaled.sock; do
  if [ -S "$place" ]; then set -- "--socket=$place"; break; fi
done
`;
const look = `${prepare}tailscale "$@" status --json || exit 1
echo '${MARK}'
tailscale "$@" serve status --json 2>/dev/null || echo '{}'
`;
const isAddress = (text: string) => /^[0-9a-f:.]+$/i.test(text);

interface Local {
  status: Row;
  serve: Row;
}
let place: string | undefined;

const run = (lab: Any, id: string, input: string, timeout = '15s') => lab.run(id, 'sh', { input, timeout });

async function readFrom(lab: Any, id: string): Promise<Local | undefined> {
  const { code, out } = await run(lab, id, look);
  if (code !== 0) return undefined;
  const [status = '', serve = '{}'] = out.split(MARK);
  return { status: JSON.parse(status), serve: JSON.parse(serve.trim() || '{}') ?? {} };
}

export async function readLocal(lab: Any): Promise<Local> {
  if (place) {
    const known = await readFrom(lab, place);
    if (known) return known;
    place = undefined;
  }
  let denied: unknown;
  for (const { id } of await placesOf(lab, /tailscale/i)) {
    const found = await readFrom(lab, id).catch((error: unknown) => {
      if (!(error instanceof HostError)) throw error;
      if (error.code === 'denied') denied = error;
      return undefined;
    });
    if (found?.status?.Self) {
      place = id;
      return found;
    }
  }
  throw denied ?? new Error('No container or machine with Tailscale found. Enter a key instead');
}

const isOwn = ({ Tags: tags, ShareeNode: sharee }: Row) =>
  !sharee && !(tags ?? []).some((tag: string) => tag.startsWith('tag:mullvad'));
const plainHost = (name: unknown) => String(name ?? '').replace(/\.$/, '');

export function devicesOf({ status }: Local): Draft<typeof device>[] {
  const users = (status.User ?? {}) as Record<string, Row>;
  const version = String(status.Version ?? '').split('-')[0];
  const list: Row[] = [
    { ...status.Self, isSelf: true },
    ...Object.values((status.Peer ?? {}) as Record<string, Row>).filter(isOwn),
  ];
  return list.map((row) => {
    const host = plainHost(row.DNSName);
    const name = host.split('.')[0] || String(row.HostName);
    const tags = (row.Tags ?? []) as string[];
    const online = row.Online === true;
    const user = users[String(row.UserID)];
    const isExpired = row.Expired === true;
    return {
      id: String(row.ID),
      name,
      state: isExpired ? 'blocked' : online ? 'online' : 'offline',
      type: deviceType(name, row.OS),
      network: 'private',
      owner: tags.length ? undefined : user?.LoginName || user?.DisplayName || undefined,
      os: systemName(row.OS),
      version: row.isSelf && version ? version : undefined,
      lastSeenAt: online ? Date.now() : momentOf(row.LastSeen),
      addedAt: momentOf(row.Created),
      expiresAt: futureOf(momentOf(row.KeyExpiry)),
      exitNode: row.ExitNodeOption || undefined,
      routes: splitRoutes(row.PrimaryRoutes ?? []).routes,
      tags: filled(tags.map((tag) => tag.replace(/^tag:/, ''))),
      hostnames: [...new Set([String(row.HostName || name), host || name])],
      ips: filled(row.TailscaleIPs as string[]),
      ...(row.isSelf || !online ? {} : ratesOf(String(row.ID), row.RxBytes ?? 0, row.TxBytes ?? 0)),
      cannot: ['block', 'unblock', 'extend', 'remove'],
    };
  });
}

const pong = /^pong from \S+ \(([^)]+)\) via (.+) in ([\d.]+)(ms|s)$/;
export async function readPaths(lab: Any): Promise<Partial<Draft<typeof device>>[]> {
  const { status } = await readLocal(lab);
  const active = Object.values((status.Peer ?? {}) as Record<string, Row>)
    .filter((row) => row.Online && row.Active && isOwn(row) && isAddress(String(row.TailscaleIPs?.[0])))
    .slice(0, MOST_PINGS);
  if (!active.length || !place) return [];
  const lines = active.map((row) => `tailscale "$@" ping -c 1 --timeout 2s ${row.TailscaleIPs[0]} 2>/dev/null`);
  const { out } = await run(lab, place, `${prepare}${lines.join('\n')}\ntrue\n`, '18s');
  return out.split('\n').flatMap((line) => {
    const [, ip, way = '', count, unit] = pong.exec(line.trim()) ?? [];
    const peer = active.find((row) => row.TailscaleIPs.includes(ip));
    if (!peer) return [];
    const relay = /^DERP\(([^)]+)\)/.exec(way)?.[1];
    const isRelayed = relay !== undefined || way.startsWith('peer-relay');
    return [
      {
        id: String(peer.ID),
        connection: isRelayed ? 'relayed' : 'direct',
        through: relay ? `relay ${relay}` : isRelayed ? 'another device' : undefined,
        latency: Number(count) * (unit === 's' ? 1000 : 1),
      } as const,
    ];
  });
}

export function servedBy({ serve }: Local): Draft<typeof route>[] {
  const web = Object.entries((serve.Web ?? {}) as Record<string, Row>).flatMap(([address, { Handlers: handlers }]) => {
    const split = address.lastIndexOf(':');
    const [host, port] = [address.slice(0, split), address.slice(split + 1)];
    const encrypted = serve.TCP?.[port]?.HTTPS === true;
    const shown = port === (encrypted ? '443' : '80') ? host : address;
    return Object.entries((handlers ?? {}) as Record<string, Row>).map(([path, handler]): Draft<typeof route> => {
      const target = handler.Proxy ? String(handler.Proxy).replace(/^https?(\+insecure)?:\/\//, '') : undefined;
      return {
        id: `${address}${path}`,
        name: path === '/' ? shown : `${shown}${path}`,
        link: `${encrypted ? 'https' : 'http'}://${shown}${path}`,
        state: 'running',
        host,
        path: path === '/' ? undefined : path,
        target: target || undefined,
        reach: serve.AllowFunnel?.[address] ? 'public' : 'private',
        protection: 'none',
        encrypted,
      };
    });
  });
  return web;
}
