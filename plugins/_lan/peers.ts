import type { Draft, device } from '@labstead/sdk';
import { deviceType, filled, splitRoutes } from '../_mesh/device.ts';
import { isAlive, ratesOf } from '../_mesh/traffic.ts';

export interface LanPeer {
  key: string;
  name?: string | null;
  routes: readonly string[];
  handshake?: number;
  received?: number;
  sent?: number;
  through?: string | null;
}
const isSingle = (route: string) => /\/(32|128)$/.test(route);

export function peerDevice(peer: LanPeer): Draft<typeof device> {
  const routes = peer.routes.map((route) => route.trim()).filter((route) => route.includes('/'));
  const ips = routes.filter(isSingle).map((route) => route.replace(/\/\d+$/, ''));
  const isUp = isAlive(peer.handshake);
  const name = peer.name || ips[0] || peer.key.slice(0, 8);
  return {
    id: `wireguard/${peer.key}`,
    name,
    state: isUp ? 'online' : 'offline',
    type: deviceType(name),
    network: 'private',
    connection: isUp ? 'direct' : undefined,
    through: peer.through || undefined,
    ...ratesOf(peer.key, peer.received ?? 0, peer.sent ?? 0),
    lastSeenAt: peer.handshake,
    ...splitRoutes(routes.filter((route) => !isSingle(route))),
    hostnames: peer.name ? [peer.name] : undefined,
    ips: filled(ips),
  };
}
