import { connect, isIP } from 'node:net';
import { type Item, type Reach, reachOf, reachOfAddress, type route as routeKind } from '@labstead/sdk';
import type { Core } from '../core.ts';
import { product } from '../product.ts';

const HOUR = 3_600_000;
const EVERY = 12 * HOUR;
const LONGEST = 8000;
const AT_ONCE = 3;
const MOST = 300;
const PROVING: (Reach | undefined)[] = ['public', 'private'];

export type Dial = (host: string, port: number) => Promise<string | undefined>;
type Route = Item<typeof routeKind>;
interface Place {
  next: number;
  reach?: Reach | undefined;
}

export const dial: Dial = (host, port) =>
  new Promise((resolve) => {
    const socket = connect({ host, port });
    const done = (address?: string) => {
      resolve(address);
      socket.destroy();
    };
    socket.setTimeout(LONGEST, () => done());
    socket.on('connect', () => done(socket.remoteAddress));
    socket.on('error', () => done());
  });

const placeOf = ({ host, encrypted }: Route): string | undefined => {
  if (reachOf({ host }) || /[*\s/]/.test(host)) return undefined;
  const [, name = '', port] = /^([^:]+?)(?::(\d{1,5}))?$/.exec(host.toLowerCase()) ?? [];
  return name.includes('.') && !isIP(name) ? `${name}:${port ?? (encrypted ? 443 : 80)}` : undefined;
};

export const createExposure = (core: Core, ask: Dial = dial) => {
  const places = new Map<string, Place>();
  let busy = false;
  let shown = '[]';

  const routes = () =>
    core.items.all<typeof routeKind>('route').flatMap((route) => {
      const place = placeOf(route);
      return place ? [{ route, place }] : [];
    });
  const publish = () => {
    const items = routes().flatMap(({ route, place }) => {
      const reach = places.get(place)?.reach;
      const { id, name, host, path, state } = route;
      return PROVING.includes(reach) ? [{ id, name, host, state, reach, ...(path ? { path } : {}) }] : [];
    });
    const text = JSON.stringify(items.map(({ state: _, ...item }) => item));
    if (text === shown) return;
    shown = text;
    core.items.apply({
      ...{ plugin: product.id, connection: 'checks', collector: 'exposure', details: true, final: true },
      items: { route: items },
    });
  };
  return {
    async work() {
      if (busy) return;
      busy = true;
      try {
        const now = Date.now();
        const wanted = new Set(routes().map(({ place }) => place));
        for (const place of places.keys()) if (!wanted.has(place)) places.delete(place);
        for (const place of [...wanted].slice(0, MOST)) if (!places.has(place)) places.set(place, { next: 0 });
        const due = [...places].filter(([, { next }]) => next <= now);
        const turn = async () => {
          for (let one = due.pop(); one; one = due.pop()) {
            const [place, entry] = one;
            const at = place.lastIndexOf(':');
            const address = await ask(place.slice(0, at), Number(place.slice(at + 1)));
            entry.next = Date.now() + (address ? EVERY : HOUR);
            if (address) entry.reach = reachOfAddress(address);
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
