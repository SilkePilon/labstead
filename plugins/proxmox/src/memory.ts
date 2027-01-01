import type { Draft, machine } from '@labstead/sdk';
import type { MemberEntry, Resource, StorageConfig } from './shapes.ts';

export type MachineFacts = Partial<Draft<typeof machine>>;
export type Machine = Draft<typeof machine>;
type Counter = { clock: number; received: number; sent: number; download?: number; upload?: number };

export interface Thin {
  metadata: number;
}

export const memory = {
  resources: [] as Resource[],
  members: [] as MemberEntry[],
  cluster: undefined as string | undefined,
  version: undefined as string | undefined,
  failover: false,
  storages: new Map<string, StorageConfig>(),
  thin: new Map<string, Thin>(),
  facts: new Map<string, MachineFacts>(),
  shells: new Set<string>(),
  agents: new Set<string>(),
  counters: new Map<string, Counter>(),
  booted: new Map<string, number>(),
  since: new Map<string, { state: string; at: number }>(),
  expected: new Map<string, { state: 'online' | 'stopped'; until: number }>(),
  updateSources: new Map<string, string>(),
};

export function learnFacts(id: string, facts: MachineFacts): MachineFacts {
  const known = { ...memory.facts.get(id), ...facts };
  memory.facts.set(id, known);
  return known;
}

export function ratesOf(
  id: string,
  clock: number,
  received: number,
  sent: number,
): { download?: number; upload?: number } {
  const before = memory.counters.get(id);
  if (before && before.clock === clock) return { download: before.download, upload: before.upload };
  const fresh = !before || clock < before.clock || received < before.received || sent < before.sent;
  const rates = fresh
    ? {}
    : {
        download: (received - before.received) / (clock - before.clock),
        upload: (sent - before.sent) / (clock - before.clock),
      };
  memory.counters.set(id, { clock, received, sent, ...rates });
  return rates;
}

export function bootOf(id: string, uptime: number | undefined, now = Date.now()): number | undefined {
  if (!uptime) {
    memory.booted.delete(id);
    return undefined;
  }
  const booted = now - uptime * 1000;
  const known = memory.booted.get(id);
  if (known !== undefined && Math.abs(known - booted) < 60_000) return known;
  memory.booted.set(id, booted);
  return booted;
}

export const onlineNodes = () =>
  memory.resources.flatMap((entry) => (entry.type === 'node' && entry.status === 'online' ? [entry.node] : []));

export function nodeOf(vmid: number): string {
  for (const entry of memory.resources)
    if ((entry.type === 'qemu' || entry.type === 'lxc') && entry.vmid === vmid) return entry.node;
  throw new Error(`Guest ${vmid} does not exist anymore`);
}
