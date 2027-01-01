import { groupUnits } from '../src/apps/group.ts';
import { nameGroups } from '../src/apps/names.ts';
import { makeUnit, type Unit } from '../src/apps/unit.ts';
import type { Inspect, Labels, Summary } from '../src/engine/types.ts';

export interface Simple {
  image: string;
  project?: string;
  service?: string;
  needs?: string[];
  env?: Record<string, string>;
  ports?: (number | [outside: number, inside: number])[];
  labels?: Labels;
  mode?: string;
  state?: string;
  status?: string;
  details?: Partial<Omit<Inspect, 'State' | 'HostConfig'>> & {
    State?: Partial<Inspect['State']>;
    HostConfig?: Inspect['HostConfig'];
  };
}

export function unit(
  name: string,
  {
    image,
    project,
    service,
    needs = [],
    env = {},
    ports = [],
    labels = {},
    mode,
    state = 'running',
    status = 'Up 2 hours',
    details = {},
  }: Simple,
): Unit {
  const all: Labels = {
    ...(project
      ? {
          'com.docker.compose.project': project,
          'com.docker.compose.service': service ?? name,
          'com.docker.compose.depends_on': needs.map((need) => `${need}:service_started:false`).join(','),
        }
      : {}),
    ...labels,
  };
  const seen: Summary = {
    Id: `${name}-id`,
    Names: [`/${name}`],
    Image: image,
    ImageID: `sha256:${name}`,
    Created: 1_798_000_000,
    Ports: ports.map((port) => {
      const [PublicPort, PrivatePort] = typeof port === 'number' ? [port, port] : port;
      return { IP: '0.0.0.0', PrivatePort, PublicPort, Type: 'tcp' };
    }),
    Labels: all,
    State: state,
    Status: status,
  };
  const { State, HostConfig, ...rest } = details;
  const full = {
    Id: seen.Id,
    Created: '2026-12-01T00:00:00Z',
    Name: `/${name}`,
    Image: seen.ImageID,
    RestartCount: 0,
    Config: { Image: image, Env: Object.entries(env).map(([key, value]) => `${key}=${value}`) },
    Mounts: [],
    NetworkSettings: { Networks: {} },
    ...rest,
    State: {
      Status: state,
      Running: state === 'running',
      ExitCode: 0,
      OOMKilled: false,
      Error: '',
      StartedAt: '2027-01-01T00:00:00Z',
      FinishedAt: new Date(Date.now() - 60_000).toISOString(),
      ...State,
    },
    HostConfig: { NetworkMode: mode ?? 'bridge', ...HostConfig },
  } as Inspect;
  return makeUnit(seen, full, new Map());
}

export function appsOf(units: Unit[]): Record<string, string[]> {
  const groups = groupUnits(units);
  const names = nameGroups(groups);
  return Object.fromEntries(groups.map((group) => [names.get(group)!, group.units.map(({ name }) => name)]));
}
