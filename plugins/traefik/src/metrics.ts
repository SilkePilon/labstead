import { HostError } from '@labstead/sdk';
import { pathOf, type TraefikLab } from './api.ts';

export interface Traffic {
  requests: number;
  errors: number;
}
export interface Counted {
  routers: Map<string, Traffic>;
  services: Map<string, Traffic>;
}

const COUNTER = /^traefik_(router|service)_requests_total\{(.*)\} (\S+)$/;
const PAUSE = 30 * 60_000;
let quietUntil = 0;

const labelOf = (labels: string, name: string) =>
  labels.match(new RegExp(`(?:^|,)${name}="((?:\\\\.|[^"\\\\])*)"`))?.[1];

function add(all: Map<string, Traffic>, name: string, count: number, isError: boolean): void {
  const before = all.get(name) ?? { requests: 0, errors: 0 };
  all.set(name, { requests: before.requests + count, errors: before.errors + (isError ? count : 0) });
}

export async function readTraffic(lab: TraefikLab): Promise<Counted | undefined> {
  if (Date.now() < quietUntil) return undefined;
  const answer = await lab.fetch(pathOf(lab, '/metrics')).catch((error: unknown) => {
    if (error instanceof HostError && error.code !== 'stopped') return undefined;
    throw error;
  });
  const counted: Counted = { routers: new Map(), services: new Map() };
  let isMetrics = false;
  if (answer?.ok)
    for await (const line of answer.lines()) {
      isMetrics ||= line.startsWith('traefik_');
      const [, kind, labels, value] = line.match(COUNTER) ?? [];
      const name = kind && labelOf(labels!, kind);
      if (!name) continue;
      const code = Number(labelOf(labels!, 'code'));
      add(kind === 'router' ? counted.routers : counted.services, name, Number(value), code >= 500);
    }
  if (isMetrics) return counted;
  quietUntil = Date.now() + PAUSE;
  return undefined;
}
