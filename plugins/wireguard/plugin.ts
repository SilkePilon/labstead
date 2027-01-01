import { type Draft, definePlugin, device, HostError, machine, part } from '@labstead/sdk';
import type { Any } from '../_arr/api.ts';
import { deviceType, filled, isExit, splitRoutes } from '../_mesh/device.ts';
import { placesOf } from '../_mesh/places.ts';
import { isAlive, ratesOf } from '../_mesh/traffic.ts';
import { askPlace, type Peer } from './src/read.ts';

const LOOK_AGAIN = 30 * 60_000;
const AT_ONCE = 4;
let known: { ids: string[]; until: number } | undefined;

async function askAll(lab: Any, ids: string[]): Promise<{ peers: Peer[]; having: string[]; fault?: unknown }> {
  const having: string[] = [];
  const peers: Peer[] = [];
  let fault: unknown;
  const waiting = [...ids];
  const work = async () => {
    for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) {
      const found = await askPlace(lab, id).catch((error: unknown) => {
        if (!(error instanceof HostError)) throw error;
        fault = error;
        return undefined;
      });
      if (!found) continue;
      having.push(id);
      peers.push(...found);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return { peers, having, fault };
}

async function peersOf(lab: Any): Promise<Peer[]> {
  if (known && known.until > Date.now()) {
    const { peers, having } = await askAll(lab, known.ids);
    if (having.length === known.ids.length) return peers;
  }
  const places = await placesOf(lab, /wireguard/i);
  const { peers, having, fault } = await askAll(
    lab,
    places.map(({ id }) => id),
  );
  if (!having.length) {
    known = undefined;
    throw fault ?? new Error('No connected machine or container has WireGuard');
  }
  known = { ids: having, until: Date.now() + LOOK_AGAIN };
  return peers;
}

const isSingle = (route: string) => /\/(32|128)$/.test(route);
function deviceOf(peer: Peer): Draft<typeof device> {
  const ips = peer.routes.filter(isSingle).map((route) => route.replace(/\/\d+$/, ''));
  const exits = peer.routes.some(isExit);
  const name = peer.name ?? ips[0] ?? (exits ? `Server of ${peer.card}` : peer.key.slice(0, 8));
  const isUp = isAlive(peer.handshake);
  return {
    id: peer.key,
    name,
    state: isUp ? 'online' : 'offline',
    type: deviceType(name) ?? (exits ? 'server' : undefined),
    network: 'private',
    connection: isUp ? 'direct' : undefined,
    ...ratesOf(peer.key, peer.received, peer.sent),
    lastSeenAt: peer.handshake,
    ...splitRoutes(peer.routes.filter((route) => !isSingle(route))),
    hostnames: peer.name ? [peer.name] : undefined,
    ips: filled(ips),
  };
}

export default definePlugin({
  id: 'wireguard',
  name: 'WireGuard',
  what: 'Devices of the private network',
  about:
    'Shows the devices of WireGuard on any connected machine or container, with their last connection and traffic.',
  group: 'Network',
  popular: 62,
  logo: 'wireguard',
  provides: { device },
  sees: [machine, part],
  finds: { images: ['linuxserver/wireguard', 'lscr.io/linuxserver/wireguard'], charts: ['wireguard'] },
  connect: {
    via: 'none',
    fields: {
      place: {
        type: 'text',
        label: 'Container or machine',
        optional: true,
        what: 'All that have WireGuard when left out',
      },
    },
    test: async (lab) => {
      const peers = await peersOf(lab);
      return { name: 'WireGuard', about: `${peers.length} ${peers.length === 1 ? 'device' : 'devices'}` };
    },
  },
  collect: {
    devices: {
      every: '30s',
      run: async (lab) => {
        const all = new Map((await peersOf(lab)).map((peer) => [peer.key, peer]));
        return { device: [...all.values()].map(deviceOf) };
      },
    },
  },
});
