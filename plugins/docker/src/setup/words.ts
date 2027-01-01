import { exposure, isPublicAddress, reachOf, type Setup } from '@labstead/sdk';
import type { Unit } from '../apps/unit.ts';
import type { Healthcheck, ImageDetails } from '../engine/types.ts';

const SECOND = 1e9;

export const restartOf = (name: string | undefined): NonNullable<Setup['restart']> => {
  if (name === 'always' || name === 'unless-stopped') return 'always';
  return name?.startsWith('on-failure') ? 'failure' : 'never';
};
export const restartNames = { always: 'unless-stopped', failure: 'on-failure', never: 'no' } as const;

export interface Check {
  interval: number;
  retries: number;
}

export function healthOf(own: Healthcheck | undefined, image: Healthcheck | undefined): Check | null | undefined {
  const test = own?.Test?.length ? own.Test : image?.Test;
  if (!test || test.length === 0) return undefined;
  if (test[0] === 'NONE') return image?.Test?.length && image.Test[0] !== 'NONE' ? null : undefined;
  return {
    interval: (own?.Interval || image?.Interval || 30 * SECOND) / 1e6,
    retries: own?.Retries || image?.Retries || 3,
  };
}

export const retriesFor = (wait: number, interval: number) => Math.max(1, Math.round(wait / interval));

export function exposureOf(ports: { ip?: string; outside?: number }[], hosts: string[]): Setup['reach'] {
  const open = ports.filter(({ outside }) => outside !== undefined);
  const entries = open.flatMap(({ ip }) => (ip ? [ip] : []));
  if (entries.some(isPublicAddress)) return 'public';
  if (hosts.length > 0) return exposure(hosts.map((host) => ({ state: 'running', reach: reachOf({ host, entries }) })));
  return open.length > 0 && entries.length === open.length && entries.every((ip) => /^(127\.|::1)/.test(ip))
    ? 'local'
    : 'private';
}

export const isBuiltHere = (image: ImageDetails | undefined) =>
  image !== undefined && (image.RepoDigests ?? []).length === 0;

export const storageOf = ({ details }: Unit): NonNullable<Setup['storage']> =>
  (details?.Mounts ?? [])
    .filter(({ Type, Source }) => Type === 'volume' || (Type === 'bind' && !Source.endsWith('.sock')))
    .map(({ Name, Source, Destination }) => ({
      id: Name ?? Source,
      name: Name ?? Source,
      path: Destination,
      grows: false,
    }));
