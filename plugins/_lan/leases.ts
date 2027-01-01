import type { Draft, device } from '@labstead/sdk';
import { homeDevice, macOf } from './device.ts';

export interface Lease {
  mac?: string;
  ip?: string;
  given?: string;
  host?: string;
  maker?: string;
}
export interface Neighbor extends Lease {
  through?: string;
}

export function joinLeases(
  neighbors: readonly Neighbor[],
  leases: readonly Lease[],
  now = Date.now(),
): Draft<typeof device>[] {
  const found = new Map<string, { near: Neighbor[]; lease?: Lease }>();
  for (const one of neighbors) {
    const mac = macOf(one.mac);
    if (!mac) continue;
    const entry = found.get(mac);
    if (entry) entry.near.push(one);
    else found.set(mac, { near: [one] });
  }
  for (const lease of leases) {
    const mac = macOf(lease.mac);
    if (!mac) continue;
    const entry = found.get(mac);
    if (entry) entry.lease ??= lease;
    else found.set(mac, { near: [], lease });
  }
  return [...found].map(([mac, { near, lease }]) => ({
    ...homeDevice({
      mac,
      given: lease?.given ?? near.find(({ given }) => given)?.given,
      host: lease?.host || near.find(({ host }) => host)?.host,
      ips: near.length ? near.map(({ ip }) => ip) : [lease?.ip],
      maker: near.find(({ maker }) => maker)?.maker ?? lease?.maker,
    }),
    state: near.length ? 'online' : 'offline',
    through: near.find(({ through }) => through)?.through,
    lastSeenAt: near.length ? now : undefined,
  }));
}
