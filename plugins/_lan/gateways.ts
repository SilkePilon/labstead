import type { Draft, internet, issue } from '@labstead/sdk';
import type { Any } from '../_arr/api.ts';

export interface Gateway {
  name: string;
  state: 'up' | 'slow' | 'down';
  latency?: number;
  loss?: number;
}
const KEY = 'gateways';

export function lineOf(gateways: Gateway[]): Pick<Draft<typeof internet>, 'state' | 'latency'> {
  const best = gateways.find(({ state }) => state === 'up') ?? gateways.find(({ state }) => state === 'slow');
  return { state: best ? 'online' : 'offline', latency: best?.latency };
}

export async function gatewayIssues(lab: Any, gateways: Gateway[], link?: string): Promise<Draft<typeof issue>[]> {
  const isOnline = gateways.some(({ state }) => state !== 'down');
  const broken = isOnline ? gateways.filter(({ state }) => state !== 'up') : [];
  const before = (await lab.keep.get<Record<string, number>>(KEY)) ?? {};
  const now = Object.fromEntries(
    broken.map(({ name, state }) => [`${name} ${state}`, before[`${name} ${state}`] ?? Date.now()]),
  );
  if (JSON.stringify(now) !== JSON.stringify(before)) await lab.keep.set(KEY, now);
  return broken.map(({ name, state, loss }) => ({
    id: `gateway/${name}`,
    name: state === 'down' ? `Gateway ${name} is offline` : `Gateway ${name} is unstable`,
    why: state === 'slow' && loss ? `${loss}% packet loss` : undefined,
    level: 'look',
    since: now[`${name} ${state}`]!,
    link,
    cannot: ['mute', 'unmute', 'resolve'],
  }));
}

const inner =
  /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;
export const isPublic = (ip: string | undefined) => Boolean(ip && /^\d+(\.\d+){3}$/.test(ip) && !inner.test(ip));
