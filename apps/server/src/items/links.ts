import type { Item, Json } from '@labstead/sdk';
import { isAddress, isInner, isLoop, parsePlace, placeKey } from './address.ts';
import { hostname } from './marks.ts';

export interface Near {
  app?: string;
  machine?: string;
  connections: string[];
  byRoute?: boolean;
}
export interface Hit {
  app: string;
  exact: boolean;
}
type Index = Map<string, Set<string>>;

const add = (index: Index, key: string, value: string) => {
  const set = index.get(key);
  if (set) set.add(value);
  else index.set(key, new Set([value]));
};
const texts = (value: unknown) => (Array.isArray(value) ? value : [value]).filter((one) => typeof one === 'string');
const idsOf = (value: unknown) => texts(value) as string[];

interface Home {
  machines: Set<string>;
  platform: string | undefined;
  connections: Set<string>;
}

export const signatureOf = (item: Item) => {
  const { name, addresses, hosts, machines, platform, origin, ports, app, machine, ips, hostnames, host } =
    item as unknown as Record<string, Json>;
  return JSON.stringify([
    name,
    addresses,
    hosts,
    machines,
    platform,
    origin,
    ports,
    app,
    machine,
    ips,
    hostnames,
    host,
  ]);
};

export function buildLinks(
  apps: Iterable<Item>,
  parts: Iterable<Item>,
  machines: Iterable<Item>,
  routes: Iterable<Item>,
) {
  const exact: Index = new Map();
  const names: Index = new Map();
  const routed: Index = new Map();
  const published: Index = new Map();
  const owners: Index = new Map();
  const homes = new Map<string, Home>();
  const field = (item: Item, name: string) => (item as unknown as Record<string, unknown>)[name];

  for (const machine of machines)
    for (const name of [...idsOf(field(machine, 'ips')), ...idsOf(field(machine, 'hostnames'))]) {
      const host = parsePlace(name)?.host;
      if (!host || isLoop(host)) continue;
      add(owners, host, machine.id);
      const short = isAddress(host) ? undefined : hostname(host);
      if (short) add(owners, short, machine.id);
    }
  const ownerOf = (host: string) => {
    const found = owners.get(host) ?? (isAddress(host) ? undefined : owners.get(hostname(host) ?? host));
    return found?.size === 1 ? [...found][0] : undefined;
  };

  for (const app of apps) {
    const on = idsOf(field(app, 'machines'));
    homes.set(app.id, {
      machines: new Set(app.machine ? [...on, app.machine] : on),
      platform: field(app, 'platform') as string | undefined,
      connections: new Set(app.from.map(({ connection }) => connection)),
    });
    for (const text of idsOf(field(app, 'addresses'))) {
      const place = parsePlace(text);
      if (!place) continue;
      const { host, port } = place;
      if (isLoop(host)) {
        if (port) for (const machine of on) add(published, `${machine}:${port}`, app.id);
        continue;
      }
      if (port) add(exact, placeKey(place), app.id);
      const owner = ownerOf(host);
      if (owner && port) add(published, `${owner}:${port}`, app.id);
      if (!owner) add(names, host, app.id);
    }
    for (const text of idsOf(field(app, 'hosts'))) {
      const host = parsePlace(text)?.host;
      if (host) add(names, host, app.id);
    }
    if (field(app, 'origin') === 'machine')
      for (const machine of on) for (const [host, ids] of owners) if (ids.has(machine)) add(names, host, app.id);
  }
  for (const part of parts) {
    if (!part.app) continue;
    const name = part.name.toLowerCase();
    add(names, name, part.app);
    for (const port of (field(part, 'ports') ?? []) as { inside?: number; outside?: number }[]) {
      if (port.inside) add(exact, `${name}:${port.inside}`, part.app);
      if (port.outside && part.machine) add(published, `${part.machine}:${port.outside}`, part.app);
    }
  }
  for (const route of routes) {
    const host = homes.has(route.app ?? '') ? parsePlace(String(field(route, 'host') ?? ''))?.host : undefined;
    if (host) add(routed, host, route.app!);
  }

  const isNear = (app: string, near: Near) => {
    const home = homes.get(app);
    if (!home) return false;
    if (near.connections.some((connection) => home.connections.has(connection))) return true;
    if (near.machine && home.machines.has(near.machine)) return true;
    const other = near.app ? homes.get(near.app) : undefined;
    if (!other) return false;
    return (
      (other.platform !== undefined && other.platform === home.platform) ||
      [...other.machines].some((machine) => home.machines.has(machine)) ||
      [...other.connections].some((connection) => home.connections.has(connection))
    );
  };
  const isPlaced = (near: Near) => near.machine !== undefined || (near.app !== undefined && homes.has(near.app));
  const choose = (found: Set<string> | undefined, near: Near, close: boolean) => {
    if (!found) return undefined;
    const [only] = found;
    if (found.size === 1 && (!close || !isPlaced(near) || isNear(only!, near))) return only;
    const nearest = [...found].filter((app) => isNear(app, near));
    return nearest.length === 1 ? nearest[0] : undefined;
  };

  return {
    machine: (host: string) => ownerOf(host.toLowerCase()),
    app(text: string, near: Near): Hit | undefined {
      const place = parsePlace(text);
      if (!place) return undefined;
      const { host, port } = place;
      const close = isInner(host) && !isAddress(host);
      const hit = (app: string | undefined, sure: boolean) => (app === undefined ? undefined : { app, exact: sure });
      if (isLoop(host)) {
        const on = near.machine ? [near.machine] : [...(homes.get(near.app ?? '')?.machines ?? [])];
        const found = new Set(on.flatMap((machine) => [...(published.get(`${machine}:${port}`) ?? [])]));
        return hit(choose(found.size ? found : undefined, near, false), true);
      }
      const owner = ownerOf(host);
      if (port) {
        const direct = choose(exact.get(`${host}:${port}`), near, close);
        if (direct) return hit(direct, true);
        const through = owner ? choose(published.get(`${owner}:${port}`), near, false) : undefined;
        if (through) return hit(through, true);
      }
      const named = choose(names.get(host), near, close);
      return hit(named ?? (near.byRoute === false ? undefined : choose(routed.get(host), near, false)), false);
    },
  };
}
export type Links = ReturnType<typeof buildLinks>;
