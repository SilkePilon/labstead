import { address, count, flag, type Question, text } from '@labstead/sdk';
import type { Any } from '../_arr/api.ts';
import { readDomain } from './domain.ts';

export const MOST = 20;

export interface AskedDomain {
  domain: string;
  queries: number;
  blocked: boolean;
}
export interface AskingClient {
  name: string;
  ip?: string;
  queries: number;
  blocked?: number;
}
export interface Reason {
  blocked: boolean;
  reason: string;
  list?: string;
  rule?: string;
}

const answerOf = <T>(value: T) => value as never;

export const topDomains = (read: (lab: Any) => Promise<AskedDomain[]>): Question<Any> => ({
  what: 'Domains that were asked for most and blocked most in the last 24 hours',
  on: 'adblock',
  output: { domain: text(), queries: count(), blocked: flag() },
  list: true,
  cache: '1m',
  run: async (lab) => answerOf(await read(lab)),
});

export const topClients = (read: (lab: Any) => Promise<AskingClient[]>): Question<Any> => ({
  what: 'Devices that asked the DNS server most in the last 24 hours',
  on: 'adblock',
  output: {
    name: text({ label: 'Device' }),
    ip: address({ optional: true, label: 'IP address' }),
    queries: count(),
    blocked: count({ optional: true }),
  },
  list: true,
  cache: '1m',
  run: async (lab) => answerOf(await read(lab)),
});

export const whyBlocked = (read: (lab: Any, domain: string) => Promise<Reason>): Question<Any> => ({
  what: 'Why a domain is blocked or not, with the list or rule that decides',
  on: 'adblock',
  input: { domain: text({ example: 'ads.example.com' }) },
  output: {
    domain: text(),
    blocked: flag(),
    reason: text(),
    list: text({ optional: true }),
    rule: text({ optional: true }),
  },
  run: async (lab, { input }) => {
    const { domain } = readDomain(input.domain);
    return answerOf({ domain, ...(await read(lab, domain)) });
  },
});
