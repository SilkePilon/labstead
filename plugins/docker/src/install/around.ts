import { readPorts } from '../apps/addresses.ts';
import { readImage } from '../apps/image.ts';
import { compose } from '../apps/labels.ts';
import { nameOf, type Unit } from '../apps/unit.ts';
import type { View } from '../collect/look.ts';
import { isData } from '../collect/volume-ids.ts';
import type { AnyLab, Network } from '../engine/types.ts';
import { parentOf } from '../host/files.ts';
import { askHelper } from '../host/helper.ts';
import { imageWithShell } from '../host/images.ts';

const mostOften = (values: (string | undefined)[]): string | undefined => {
  const counts = new Map<string, number>();
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort(([, one], [, two]) => two - one)[0]?.[0];
};

export const stacksFolder = ({ units }: View): string => {
  const folders = new Set(
    units.flatMap(({ labels }) => (labels[compose.folder]?.startsWith('/') ? [labels[compose.folder]!] : [])),
  );
  return (
    mostOften(
      [...folders]
        .filter((folder) => !/^\/(tmp|data\/compose)(\/|$)/.test(folder))
        .map(parentOf)
        .filter((folder) => folder !== '/'),
    ) ?? '/opt/stacks'
  );
};

export function dataFolder({ units }: View): string | undefined {
  const bases = units.flatMap((unit) =>
    (unit.details?.Mounts ?? []).flatMap(({ Type, Source }) => {
      const parts = Source.split('/');
      const index = parts.findIndex((part) => part === unit.name || part === unit.place.service);
      return Type === 'bind' && index > 1 && isData(Source) ? [parts.slice(0, index).join('/')] : [];
    }),
  );
  const base = mostOften(bases);
  return base && bases.filter((one) => one === base).length > 1 ? base : undefined;
}

export const usualValue = ({ units }: View, name: string) => mostOften(units.map(({ env }) => env[name]));

const proxies = /^(traefik|caddy|caddy-docker-proxy|nginx-proxy-manager|npmplus|swag|nginx-proxy|zoraxy)$/;
export async function proxyNetwork(lab: AnyLab, { units }: View): Promise<string | undefined> {
  const proxy = units.find(({ image, seen }) => seen.State === 'running' && proxies.test(readImage(image).base));
  if (!proxy) return undefined;
  const names = Object.keys(proxy.details?.NetworkSettings.Networks ?? {}).filter(
    (name) => !/^(host|none|bridge)$/.test(name),
  );
  if (names.length === 0) return undefined;
  const networks = await Promise.all(names.map((name) => lab.get<Network>(`/networks/${encodeURIComponent(name)}`)));
  const shared = networks
    .map(({ Name, Containers }) => ({ Name, count: Object.keys(Containers ?? {}).length }))
    .filter(({ count }) => count > 1);
  return shared.sort((one, two) => two.count - one.count)[0]?.Name;
}

export class Ports {
  readonly #used: Map<string, string>;

  constructor(used: Map<string, string>) {
    this.#used = used;
  }

  owner(port: number, protocol: string): string | undefined {
    return this.#used.get(`${port}/${protocol}`);
  }

  take(wanted: number, protocol: string, name: string, exact = false): number {
    let port = wanted < 1024 && !exact ? wanted + 8000 : wanted;
    while (this.owner(port, protocol) !== undefined) port++;
    this.#used.set(`${port}/${protocol}`, name);
    return port;
  }
}

export function readListening(text: string): string[] {
  let protocol = 'tcp';
  return text.split('\n').flatMap((line) => {
    if (line.startsWith('=')) protocol = line.slice(1);
    const [, port, state] = /^\s*\d+: [0-9A-F]+:([0-9A-F]{4}) [0-9A-F]+:[0-9A-F]{4} ([0-9A-F]{2})/.exec(line) ?? [];
    return port && (protocol === 'udp' ? state === '07' : state === '0A')
      ? [`${Number.parseInt(port, 16)}/${protocol}`]
      : [];
  });
}

export async function usedPorts(lab: AnyLab, units: Unit[]): Promise<Ports> {
  const used = new Map<string, string>();
  const { out } = await askHelper(lab, {
    use: 'ports',
    image: await imageWithShell(lab),
    entrypoint: ['sh', '-c'],
    cmd: ['echo =tcp; cat /proc/net/tcp /proc/net/tcp6; echo =udp; cat /proc/net/udp /proc/net/udp6'],
    minutes: 2,
    host: { NetworkMode: 'host', UsernsMode: 'host' },
  });
  for (const key of readListening(out)) used.set(key, 'another program');
  for (const unit of units)
    for (const { outside, protocol } of readPorts(unit))
      if (outside) used.set(`${outside}/${protocol}`, nameOf(unit.seen));
  return new Ports(used);
}
