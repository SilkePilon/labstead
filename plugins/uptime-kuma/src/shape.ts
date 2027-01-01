import type { certificate, check, Draft } from '@labstead/sdk';
import { problemOf } from '../../_checks/values.ts';

export type Check = Draft<typeof check>;
export type Certificate = Draft<typeof certificate>;
export interface Found {
  check: Check[];
  certificate: Certificate[];
}
export interface Beat {
  status: number;
  time?: string;
  msg?: string | null;
  ping?: number | null;
}
export interface Target {
  type?: string;
  url?: string | null;
  hostname?: string | null;
  port?: number | string | null;
}

const DOWN = 0;
const UP = 1;
const PENDING = 2;
const MAINTENANCE = 3;
const types: Record<string, Check['type']> = {
  http: 'http',
  keyword: 'http',
  'json-query': 'http',
  port: 'tcp',
  ping: 'ping',
  dns: 'dns',
};
export const typeOf = (type: string | undefined) => types[type ?? ''] ?? 'other';
export const timeOf = (text: string | undefined) => {
  const at = text
    ? Date.parse(`${text.trim().replace(' ', 'T')}${/Z|[+-]\d\d:\d\d$/.test(text) ? '' : 'Z'}`)
    : Number.NaN;
  return Number.isNaN(at) ? undefined : at;
};
const present = (value: string | number | null | undefined) =>
  value === null || value === undefined || value === '' || value === 'null' ? undefined : String(value);
export function targetOf({ type, url, hostname, port }: Target): string | undefined {
  const host = present(hostname);
  const address = present(url);
  if (typeOf(type) !== 'http' && host) return type === 'port' && present(port) ? `${host}:${port}` : host;
  return address && !/^https?:\/\/$/.test(address) ? address : undefined;
}
export const pausedState = { state: 'stopped', up: 100 } as const;

export function resultOf({
  status,
  time,
  msg,
  ping,
}: Beat): Pick<Check, 'state' | 'up' | 'responseTime' | 'checkedAt' | 'problem'> {
  const checkedAt = timeOf(time);
  if (status === MAINTENANCE) return { ...pausedState, checkedAt, problem: 'Maintenance' };
  const isUp = status === UP;
  return {
    state: isUp ? 'running' : status === PENDING ? 'starting' : 'down',
    up: isUp ? 100 : 0,
    responseTime: isUp && typeof ping === 'number' && ping >= 0 ? ping : undefined,
    checkedAt,
    problem: status === DOWN || status === PENDING ? problemOf(msg) : undefined,
  };
}
export function sinceOf(beats: Beat[]): number | undefined {
  const now = beats.at(-1)?.status;
  const before = beats.findLastIndex(({ status }) => status !== now);
  return before < 0 ? undefined : timeOf(beats[before + 1]?.time);
}
