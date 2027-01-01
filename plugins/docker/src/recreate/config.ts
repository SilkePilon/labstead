import type { Setup } from '@labstead/sdk';
import { readEnv } from '../apps/unit.ts';
import type { ContainerConfig, Endpoint, HostConfig, ImageDetails, Inspect } from '../engine/types.ts';
import { healthOf, restartNames, retriesFor } from '../setup/words.ts';

export type Body = ContainerConfig & {
  Labels: Record<string, string>;
  HostConfig: HostConfig;
  NetworkingConfig: { EndpointsConfig: Record<string, Endpoint> };
};
export interface Recipe {
  body: Body;
  later: [name: string, endpoint: Endpoint][];
}

const same = (one: unknown, two: unknown) => JSON.stringify(one ?? null) === JSON.stringify(two ?? null);
const without = <T>(own: Record<string, T> | null | undefined, given: Record<string, T> | null | undefined) =>
  Object.fromEntries(Object.entries(own ?? {}).filter(([name, value]) => !same(given?.[name], value)));

function ownConfig(
  details: Inspect,
  labels: Record<string, string>,
  old: ImageDetails | undefined,
): ContainerConfig & { Labels: Record<string, string> } {
  const { Config: config, Id, HostConfig: host } = details;
  const given = old?.Config ?? {};
  const env = new Set(given.Env ?? []);
  const inherited = [
    'Cmd',
    'Entrypoint',
    'WorkingDir',
    'User',
    'StopSignal',
    'Healthcheck',
    'Volumes',
    'ExposedPorts',
    'Shell',
    'OnBuild',
  ] as const;
  const own: Record<string, unknown> = { ...config };
  for (const key of inherited) if (same(own[key], given[key])) delete own[key];
  if (config.Entrypoint && own.Entrypoint && !own.Cmd) own.Cmd = config.Cmd;
  const borrowed = /^(container:|host$)/.test(host.NetworkMode ?? '') || host.UTSMode === 'host';
  if (config.Hostname === Id.slice(0, 12) || borrowed) delete own.Hostname;
  if (borrowed) delete own.Domainname;
  if (/^container:/.test(host.NetworkMode ?? '')) delete own.ExposedPorts;
  delete own.MacAddress;
  return {
    ...own,
    Image: config.Image,
    Env: (config.Env ?? []).filter((line) => !env.has(line)),
    Labels: without(labels, given.Labels),
    ...(own.ExposedPorts ? { ExposedPorts: without(config.ExposedPorts, given.ExposedPorts) } : {}),
    ...(own.Volumes ? { Volumes: without(config.Volumes, given.Volumes) } : {}),
  };
}

function ownHost(details: Inspect): HostConfig {
  const { HostConfig: host, Mounts } = details;
  const targets = new Set([
    ...(host.Binds ?? []).map(
      (bind) => bind.split(':').at(/:(ro|rw|z|Z|[a-z,]+)$/.test(bind) && bind.split(':').length > 2 ? -2 : -1)!,
    ),
    ...(host.Mounts ?? []).map(({ Target }) => Target),
    ...Object.keys(host.Tmpfs ?? {}),
  ]);
  const borrowed = (host.VolumesFrom ?? []).length > 0;
  const lost = (Mounts ?? []).filter(
    ({ Type, Name, Destination }) => Type === 'volume' && Name && !targets.has(Destination) && !borrowed,
  );
  const kept: HostConfig = {
    ...host,
    Binds: [
      ...(host.Binds ?? []),
      ...lost.map(({ Name, Destination, RW }) => `${Name}:${Destination}${RW === false ? ':ro' : ''}`),
    ],
  };
  delete kept.ContainerIDFile;
  delete kept.KernelMemory;
  delete kept.KernelMemoryTCP;
  if (kept.NanoCpus) for (const key of ['CpuPeriod', 'CpuQuota'] as const) delete kept[key];
  if (/^(container:|host$|none$)/.test(host.NetworkMode ?? ''))
    return { ...kept, ...(host.NetworkMode!.startsWith('container:') ? { PortBindings: {} } : {}) };
  return kept;
}

function ownEndpoints(details: Inspect, mac: string | undefined): [string, Endpoint][] {
  const mode = details.HostConfig.NetworkMode ?? 'default';
  if (/^(container:|host$|none$)/.test(mode)) return [];
  const short = details.Id.slice(0, 12);
  const name = details.Name.replace(/^\//, '');
  const main = mode === 'default' ? 'bridge' : mode;
  return Object.entries(details.NetworkSettings.Networks ?? {})
    .sort(([one], [two]) => Number(two === main) - Number(one === main))
    .map(([network, { IPAMConfig, Links, Aliases, DriverOpts, GwPriority }]) => {
      const aliases = (Aliases ?? []).filter((alias) => alias !== short && alias !== name);
      return [
        network,
        {
          ...(IPAMConfig && Object.keys(IPAMConfig).length > 0 ? { IPAMConfig } : {}),
          ...(Links?.length ? { Links } : {}),
          ...(aliases.length > 0 && network !== 'bridge' ? { Aliases: aliases } : {}),
          ...(DriverOpts ? { DriverOpts } : {}),
          ...(GwPriority ? { GwPriority } : {}),
          ...(mac && network === main ? { MacAddress: mac } : {}),
        },
      ];
    });
}

function change(body: Body, wanted: Partial<Setup>, details: Inspect, old: ImageDetails | undefined): void {
  const host = body.HostConfig;
  if (wanted.image !== undefined) body.Image = wanted.image;
  Object.assign(host, limitsOf(wanted, host));
  if (wanted.restart !== undefined) host.RestartPolicy = { Name: restartNames[wanted.restart], MaximumRetryCount: 0 };
  if (wanted.wait === null) body.Healthcheck = { Test: ['NONE'] };
  else if (wanted.wait !== undefined) {
    const own = details.Config.Healthcheck;
    const check = healthOf(own?.Test?.[0] === 'NONE' ? undefined : own, old?.Config?.Healthcheck);
    if (!check) throw new Error('The image has no health check');
    body.Healthcheck = {
      ...(own?.Test?.[0] === 'NONE' ? old?.Config?.Healthcheck : (own ?? old?.Config?.Healthcheck)),
      Retries: retriesFor(wanted.wait, check.interval),
    };
  }
  if (wanted.reach === 'public')
    throw new Error('Make the app public in the reverse proxy or tunnel. Docker itself cannot do that');
  if (wanted.reach !== undefined)
    host.PortBindings = Object.fromEntries(
      Object.entries(host.PortBindings ?? {}).map(([port, list]) => [
        port,
        (list ?? []).map((one) => ({
          ...one,
          HostIp: wanted.reach === 'local' ? '127.0.0.1' : /^127\./.test(one.HostIp ?? '') ? '' : one.HostIp,
        })),
      ]),
    );
  if (wanted.variables !== undefined) {
    const known = readEnv(body.Env);
    body.Env = wanted.variables.map(({ name, value, secret }) => {
      if (value === undefined && secret !== undefined && known[name] === undefined)
        throw new Error(`The value of ${name} is missing`);
      return `${name}=${value ?? known[name] ?? ''}`;
    });
  }
}

export function limitsOf(wanted: Partial<Setup>, host: HostConfig): HostConfig {
  const limits: HostConfig = {};
  if (wanted.memory !== undefined) {
    const swap = host.MemorySwap ?? 0;
    limits.Memory = wanted.memory ?? 0;
    limits.MemorySwap =
      wanted.memory === null
        ? 0
        : swap === -1
          ? -1
          : host.Memory && swap > 0
            ? wanted.memory + (swap - host.Memory)
            : wanted.memory * 2;
  }
  if (wanted.reserved !== undefined) limits.MemoryReservation = wanted.reserved ?? 0;
  if (wanted.cpu !== undefined)
    Object.assign(limits, { NanoCpus: Math.round((wanted.cpu ?? 0) * 1e9), CpuQuota: 0, CpuPeriod: 0 });
  return limits;
}

export function makeRecipe(
  details: Inspect,
  labels: Record<string, string>,
  old: ImageDetails | undefined,
  wanted: Partial<Setup>,
  many: boolean,
  mac?: string,
): Recipe {
  const endpoints = ownEndpoints(details, many ? mac : undefined);
  const first = many ? endpoints : endpoints.slice(0, 1);
  const body: Body = {
    ...ownConfig(details, labels, old),
    ...(mac && !many ? { MacAddress: mac } : {}),
    HostConfig: ownHost(details),
    NetworkingConfig: { EndpointsConfig: Object.fromEntries(first) },
  };
  change(body, wanted, details, old);
  return { body, later: many ? [] : endpoints.slice(1) };
}
