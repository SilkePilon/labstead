import type { Connection, PluginEntry } from '@labstead/protocol';
import type { Finds, Item } from '@labstead/sdk';
import { isAddress, isInner, parsePlace } from '../../items/address.ts';
import { type Spot, spotsAt, webSpots } from '../apps/places.ts';
import type { Around } from '../around.ts';
import { addressName } from '../creds.ts';
import { isHomeIp } from '../network/subnets.ts';
import { domainOf } from './domains.ts';

const MOST_HOSTS = 64;
const MOST_OF_MACHINE = 3;

export interface Home {
  around: Around;
  machines: Item[];
  routes: Item[];
  connections: Connection[];
  entryOf(plugin: string): PluginEntry | undefined;
  url: string | null;
}
export interface Hosts {
  hosts: string[];
  ips: string[];
  domains: string[];
}

const ipsOf = (machine: Item) =>
  ((machine as Item & { ips?: string[] }).ips ?? []).filter(isHomeIp).slice(0, MOST_OF_MACHINE);

export function readHosts({ around, machines, routes, connections, entryOf, url }: Home): Hosts {
  const own = around.nets.map(({ address }) => address).filter(isHomeIp);
  const near = around.cluster
    ? [around.gateway]
    : around.container
      ? [around.gateway, 'host.docker.internal']
      : ['127.0.0.1'];
  const known = machines.flatMap(ipsOf);
  const linked = connections.flatMap(({ plugin, fields }) => {
    const entry = entryOf(plugin);
    const field = entry && addressName(entry);
    const host = field && parsePlace(fields[field] ?? '')?.host;
    return host ? [{ plugin, host }] : [];
  });
  const places = linked.map(({ host }) => host).filter((host) => (isAddress(host) ? isHomeIp(host) : !isInner(host)));
  const twins = linked.flatMap(({ plugin, host }) => {
    const domain = domainOf(host);
    const isNamed = host.split('.')[0]!.replaceAll('-', '') === plugin.replaceAll('-', '');
    return !isAddress(host) && isNamed && domain.includes('.') ? [domain] : [];
  });
  const shown = routes.flatMap((route) => parsePlace((route as Item & { host?: string }).host ?? '')?.host ?? []);
  const site = url ? parsePlace(url)?.host : undefined;
  const named = [...(site ? [site] : []), ...shown].filter((host) => !isAddress(host)).map(domainOf);
  const hosts = [...known, ...places, ...own, ...near].filter((host) => host !== null);
  return {
    hosts: [...new Set(hosts)].slice(0, MOST_HOSTS),
    ips: [...new Set([...own, ...known])],
    domains: [...new Set([...twins, ...named.filter((domain) => domain.includes('.')), ...around.domains])],
  };
}

export function spotsOf(find: Finds, { hosts }: Hosts, names: Map<string, string>, web: boolean): Spot[] {
  const places = [...names].map(([name, ip]) => (name.endsWith('.local') ? ip : name));
  const spots = [
    ...places.flatMap((host) => [...(web ? webSpots(host) : []), ...spotsAt(host, find)]),
    ...hosts.flatMap((host) => spotsAt(host, find)),
  ];
  return [...new Map(spots.map((spot) => [`${spot.host} ${spot.port}`, spot])).values()];
}
