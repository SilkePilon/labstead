import type { Group } from './group.ts';
import { readGiven, readSites, unraidPage } from './labels.ts';
import type { Unit } from './unit.ts';

export interface Opening {
  inside: number;
  outside?: number;
  protocol: 'tcp' | 'udp';
  ip?: string;
}

const anywhere = new Set(['', '0.0.0.0', '::', '[::]']);
const isLocal = (ip: string | undefined) => ip !== undefined && (/^127\./.test(ip) || ip === '::1');

export function readPorts({ seen, details }: Unit): Opening[] {
  const found = new Map<string, Opening>();
  const add = (inside: number, type: string, outside?: number, ip?: string) => {
    const protocol = type === 'udp' ? 'udp' : 'tcp';
    const key = `${inside}/${protocol}/${outside ?? ''}`;
    const bound = ip !== undefined && !anywhere.has(ip) ? { ip } : {};
    if (!found.has(key)) found.set(key, { inside, protocol, ...(outside ? { outside } : {}), ...bound });
  };
  for (const { PrivatePort, PublicPort, Type, IP } of seen.Ports ?? []) add(PrivatePort, Type, PublicPort, IP);
  if (found.size === 0) {
    for (const [name, list] of Object.entries(details?.HostConfig.PortBindings ?? {})) {
      const [port, type = 'tcp'] = name.split('/');
      for (const { HostIp, HostPort } of list ?? []) add(Number(port), type, Number(HostPort) || undefined, HostIp);
    }
  }
  const all = [...found.values()];
  const shown = new Set(all.filter(({ outside }) => outside).map(({ inside, protocol }) => `${inside}/${protocol}`));
  return all
    .filter(({ inside, outside, protocol }) => outside !== undefined || !shown.has(`${inside}/${protocol}`))
    .sort((a, b) => a.inside - b.inside || (a.outside ?? 0) - (b.outside ?? 0));
}

const notWeb = new Set([
  22, 25, 53, 110, 143, 465, 587, 993, 995, 1883, 2222, 3306, 5432, 6379, 6881, 8883, 11211, 27017, 51820,
]);
const secure = new Set([443, 8443, 9443, 8971]);

function findPage(ports: Opening[], wanted: (number | undefined)[]): Opening | undefined {
  const open = ports.filter(({ protocol, outside, ip }) => protocol === 'tcp' && outside !== undefined && !isLocal(ip));
  for (const port of wanted) {
    const found = open.find(({ inside }) => inside === port);
    if (found) return found;
  }
  const likely = open.filter(({ inside }) => !notWeb.has(inside));
  return likely.find(({ inside }) => inside === 80) ?? likely[0];
}

const withPort = (host: string, port: number) => `${host.includes(':') ? `[${host}]` : host}:${port}`;

function fromUnraid(text: string, ports: Opening[], ip: string | undefined): string | undefined {
  if (text.includes('[IP]') && !ip) return undefined;
  const filled = text
    .replaceAll('[IP]', ip ?? '')
    .replace(
      /\[PORT:(\d+)\]/g,
      (_all, port: string) => `${ports.find(({ inside }) => inside === Number(port))?.outside ?? port}`,
    );
  return URL.canParse(filled) && /^https?:/.test(filled) ? filled : undefined;
}

export interface Reachable {
  link?: string;
  addresses: string[];
  hosts: string[];
}

export function findAddresses({ units, main }: Group, machine: { ips: string[] }): Reachable {
  const own = [main, ...units.filter((unit) => unit !== main && !unit.helper)];
  const through = main.through
    ? units.filter((unit) => unit.seen.Id.startsWith(main.through!) || unit.name === main.through)
    : [];
  const sites = own.flatMap(({ labels }) => readSites(labels));
  const mainPorts = [main, ...through].flatMap(readPorts);
  const hostMode = main.details?.HostConfig.NetworkMode === 'host';
  const servicePort = main.service?.port;
  const ports =
    hostMode && servicePort ? [{ inside: servicePort, outside: servicePort, protocol: 'tcp' as const }] : mainPorts;
  const ip = machine.ips[0];
  const page = findPage(ports, [sites[0]?.port, servicePort]);
  const address = page?.ip ?? ip;
  const unraid = unraidPage(main.labels);
  const site = sites[0];
  const link =
    readGiven(main.labels).link ??
    (site ? `${site.secure ? 'https' : 'http'}://${site.host}` : undefined) ??
    (unraid ? fromUnraid(unraid, ports, ip) : undefined) ??
    (page && address
      ? `${secure.has(page.inside) ? 'https' : 'http'}://${withPort(address, page.outside!)}`
      : undefined);
  const open = (hostMode ? ports : [...own, ...through].flatMap(readPorts)).filter(
    (port) => port.protocol === 'tcp' && port.outside && !isLocal(port.ip),
  );
  return {
    ...(link ? { link } : {}),
    addresses: [
      ...new Set(
        open.flatMap(({ outside, ip: bound }) =>
          (bound ? [bound] : machine.ips.slice(0, 1)).map((host) => withPort(host, outside!)),
        ),
      ),
    ],
    hosts: [...new Set(sites.map(({ host }) => host.replace(/:\d+$/, '')))],
  };
}
