import { isIP } from 'node:net';
import type { Finds, Item, Via } from '@labstead/sdk';
import { isInner, isLoop, parsePlace } from '../../items/address.ts';
import type { Around } from '../around.ts';
import type { Match, Part } from './rules.ts';

export type Way = 'cluster' | 'tunnel' | 'network' | 'port' | 'proxy';
export interface Spot {
  way: Way;
  host: string;
  port: number;
  secure: boolean | null;
}
export interface Scene {
  around: Around;
  own?: Part;
  machines: Item[];
  routes: Item[];
}
const MOST_PORTS = 6;
const quiet = new Set([22, 25, 53, 110, 143, 465, 587, 993, 995, 1900, 6881]);
const securePorts = new Set([443, 8443, 9443, 8006, 8007]);

export const portsOf = (find: Finds): number[] => [
  ...new Set([find.port, ...(find.ports ?? [])].filter((port) => port !== undefined)),
];
const field = <T>(item: Item, name: string) => (item as unknown as Record<string, unknown>)[name] as T | undefined;

const secureOf = (find: Finds, port: number) => find.https ?? (securePorts.has(port) ? true : null);
export const spotsAt = (host: string, find: Finds): Spot[] =>
  portsOf(find).map((port) => ({ way: 'port', host, port, secure: secureOf(find, port) }));
export const webSpots = (host: string): Spot[] => [
  { way: 'proxy', host, port: 443, secure: true },
  { way: 'proxy', host, port: 80, secure: false },
];

function wantedPorts(find: Finds, part: Part | undefined): number[] {
  const named = portsOf(find);
  if (!find.probe) return named;
  const open = (part?.ports ?? []).filter(({ protocol, inside }) => protocol !== 'udp' && !quiet.has(inside));
  return [...new Set([...named, ...open.map(({ inside }) => inside)])].slice(0, Math.max(named.length, MOST_PORTS));
}

const isOwnMachine = (machine: Item, { around, own }: Scene) =>
  own
    ? own.machine === machine.id
    : !around.container &&
      (field<string[]>(machine, 'ips') ?? []).some((ip) => around.nets.some(({ address }) => address === ip));

export function findSpots({ find, app, part }: Omit<Match, 'rules'>, scene: Scene, web = true): Spot[] {
  const { around, own, machines, routes } = scene;
  const ports = wantedPorts(find, part);
  const isSure = (port: number | undefined) => web || port === undefined || portsOf(find).includes(port);
  const spots: Spot[] = [];
  const add = (way: Way, host: string, port: number, secure = secureOf(find, port)) => {
    if (!spots.some((spot) => spot.host === host && spot.port === port)) spots.push({ way, host, port, secure });
  };

  const places = (app.addresses ?? []).flatMap((text) => parsePlace(text) ?? []).filter(({ port }) => isSure(port));
  const inCluster = places.filter(({ host }) => /\.svc(\.|$)/.test(host));
  if (around.cluster && own?.platform === (part?.platform ?? app.platform))
    for (const { host, port } of inCluster) for (const one of port ? [port] : ports) add('cluster', host, one);
  else
    for (const { host, port } of inCluster)
      if (host.endsWith('.svc')) for (const one of port ? [port] : ports) add('tunnel', host, one);

  const shared = part?.networks?.some((network) => own?.networks?.includes(network) && own.machine === part.machine);
  if (shared && part) for (const port of ports) add('network', part.name, port);

  const machine = machines.find(({ id }) => id === (part?.machine ?? app.machines?.[0]));
  const ips = machine ? (field<string[]>(machine, 'ips') ?? []).filter((ip) => isIP(ip) === 4 || isIP(ip) === 6) : [];
  const hosts = ips.slice(0, 2);
  const near = around.container ? around.gateway : '127.0.0.1';
  if (machine && near && isOwnMachine(machine, scene)) hosts.push(near);
  const onHost = part !== undefined && !part.ports?.length && !part.networks?.length;
  const openings = ports.flatMap((inside) => {
    const open = part?.ports?.filter((one) => one.inside === inside && one.outside && one.protocol !== 'udp') ?? [];
    return open.length
      ? open.map(({ outside }) => ({ inside, outside: outside! }))
      : onHost || part?.networks?.includes('host')
        ? [{ inside, outside: inside }]
        : [];
  });
  if (part?.type === 'container' && !shared && openings.length === 0)
    for (const port of ports) add('tunnel', part.name.toLowerCase(), port);
  for (const host of hosts)
    for (const { inside, outside } of openings) add('port', host, outside, secureOf(find, inside));
  const isService = (host: string) => inCluster.some((one) => one.host.startsWith(`${host}.svc`));
  for (const { host, port } of places)
    if (port && !isLoop(host) && !isInner(host) && !isService(host)) add('port', host, port);

  for (const route of web ? routes : []) {
    const host = route.app === app.id ? parsePlace(field<string>(route, 'host') ?? '') : undefined;
    if (host)
      add(
        'proxy',
        host.host,
        host.port ?? (field<boolean>(route, 'encrypted') === false ? 80 : 443),
        field<boolean>(route, 'encrypted') ?? null,
      );
  }
  return spots;
}

export function joinable({ part }: Match, { own }: Scene): string | undefined {
  if (!part || !own || own.machine !== part.machine) return undefined;
  const open = part.networks?.filter((name) => !['host', 'none'].includes(name) && !own.networks?.includes(name)) ?? [];
  return open.find((name) => name !== 'bridge');
}

const schemes: Partial<Record<Via, string>> = { mqtt: 'mqtt://', docker: 'tcp://', snmp: '', ssh: '' };
const usual: Record<string, number> = { http: 80, https: 443 };
export function writeAddress(spot: Spot, via: Via, path = '', secure = false): string {
  const host = isIP(spot.host) === 6 ? `[${spot.host}]` : spot.host;
  if (via !== 'http' && via !== 'kubernetes') return `${schemes[via] ?? ''}${host}:${spot.port}`;
  const scheme = secure ? 'https' : 'http';
  const port = usual[scheme] === spot.port ? '' : `:${spot.port}`;
  return `${scheme}://${host}${port}${path.replace(/\/+$/, '')}`;
}
