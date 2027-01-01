import type { Endpoint, HostConfig, ImageDetails, Inspect } from '../engine/types.ts';

const secured = [
  'Privileged',
  'CapAdd',
  'CapDrop',
  'SecurityOpt',
  'GroupAdd',
  'UsernsMode',
  'ReadonlyRootfs',
  'Tmpfs',
  'ShmSize',
  'Ulimits',
  'PidsLimit',
  'Runtime',
  'CgroupParent',
  'Memory',
  'MemorySwap',
  'MemoryReservation',
  'NanoCpus',
  'CpuQuota',
  'CpuPeriod',
  'CpusetCpus',
  'Dns',
  'DnsOptions',
  'DnsSearch',
  'ExtraHosts',
] as const;

function mountsOf({ HostConfig: host, Mounts }: Inspect): HostConfig['Mounts'] {
  const given = new Map((host.Mounts ?? []).map((mount) => [mount.Target, mount]));
  return (Mounts ?? []).flatMap(({ Type, Name, Source, Destination }) => {
    if (Type !== 'volume' && Type !== 'bind') return [];
    const source = Type === 'volume' ? Name : Source;
    return source
      ? [{ ...given.get(Destination), Type, Source: source, Target: destinationOf(Destination), ReadOnly: false }]
      : [];
  });
}
const destinationOf = (path: string) => path.replace(/(.)\/+$/, '$1');

function securityOf({ HostConfig: host, ProcessLabel }: Inspect): string[] {
  const options = (host.SecurityOpt as string[] | null | undefined) ?? [];
  const level = /:(s0:c[\d,c]+)$/.exec(ProcessLabel ?? '')?.[1];
  return level && !options.some((option) => option.startsWith('label'))
    ? [...options, `label=level:${level}`]
    : options;
}

export interface Neighbour {
  env: string[];
  host: HostConfig;
  networks: [name: string, endpoint: Endpoint][];
  address: string | undefined;
}

export function neighbourOf(details: Inspect, old: ImageDetails | undefined): Neighbour {
  const { HostConfig: host, Config: config } = details;
  const mode = host.NetworkMode ?? 'default';
  const given = new Set(old?.Config?.Env ?? []);
  const kept: HostConfig = Object.fromEntries(
    secured.filter((key) => host[key] !== undefined && host[key] !== null).map((key) => [key, host[key]]),
  );
  if (kept.NanoCpus) for (const key of ['CpuQuota', 'CpuPeriod'] as const) delete kept[key];
  const env = (config.Env ?? []).filter((line) => !given.has(line));
  const base = { ...kept, SecurityOpt: securityOf(details), Mounts: mountsOf(details) };
  if (mode === 'host' || mode.startsWith('container:'))
    return { env, host: { ...base, NetworkMode: mode }, networks: [], address: '127.0.0.1' };
  if (mode === 'none')
    return { env, host: { ...base, NetworkMode: `container:${details.Id}` }, networks: [], address: '127.0.0.1' };
  const main = mode === 'default' ? 'bridge' : mode;
  const all = Object.entries(details.NetworkSettings.Networks ?? {}).sort(
    ([one], [two]) => Number(two === main) - Number(one === main),
  );
  const named = all.some(([name]) => name !== 'bridge' && name !== 'podman');
  return {
    env,
    host: { ...base, NetworkMode: all[0]?.[0] ?? mode },
    networks: all.map(([name]) => [name, {}]),
    address: named ? details.Name.replace(/^\//, '') : all[0]?.[1].IPAddress || undefined,
  };
}
