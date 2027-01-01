import { type Draft, type device, HostError, type issue } from '@labstead/sdk';
import { type Any, type Row, timeOf } from '../../_arr/api.ts';
import type { AskedDomain, AskingClient, Reason } from '../../_dns/questions.ts';
import type { Bucket } from '../../_dns/rising.ts';

export interface Status {
  state: 'running' | 'stopped' | 'down';
  pausedUntil?: number;
  clients?: number;
  listed?: number;
  listsAt?: number;
}
export interface Api {
  cannot: string[];
  version: (lab: Any) => Promise<string>;
  status: (lab: Any) => Promise<Status>;
  buckets: (lab: Any, from?: number) => Promise<Bucket[]>;
  devices: (lab: Any) => Promise<Draft<typeof device>[]>;
  issues: (lab: Any) => Promise<Draft<typeof issue>[]>;
  domains: (lab: Any) => Promise<AskedDomain[]>;
  clients: (lab: Any) => Promise<AskingClient[]>;
  why: (lab: Any, domain: string) => Promise<Reason>;
  block: (lab: Any, on: boolean, time?: number) => Promise<void>;
  rule: (lab: Any, side: 'allow' | 'deny', domain: string, below: boolean) => Promise<void>;
}

export const SIZE = 600_000;
export const seconds = (value: unknown) => (Number(value) > 0 ? Number(value) * 1000 : undefined);
export const belowPattern = (domain: string) => `(\\.|^)${domain.replaceAll('.', '\\.')}$`;
export { type Any, HostError, type Row, timeOf };
