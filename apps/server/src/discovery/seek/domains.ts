import { Resolver } from 'node:dns/promises';
import type { Finds } from '@labstead/sdk';
import { hearNames } from '../network/listen.ts';
import { isNear } from '../network/subnets.ts';
import { inTurn } from '../work.ts';

const AT_ONCE = 16;
const MOST_IPS = 12;
const MOST_DOMAINS = 6;
const WAIT = 1200;
const notHome = /(^|\.)(local|cluster\.local|arpa|svc)$/;

export interface Names {
  find(name: string): Promise<string[]>;
  reverse(ip: string): Promise<string[]>;
  hear(names: string[]): Promise<Map<string, string>>;
}
export const realNames = (): Names => {
  const resolver = new Resolver({ timeout: WAIT, tries: 1 });
  return { find: (name) => resolver.resolve4(name), reverse: (ip) => resolver.reverse(ip), hear: hearNames };
};

const clean = (name: string) => name.toLowerCase().replace(/\.$/, '');
export const domainOf = (host: string) => clean(host).split('.').slice(1).join('.');

export async function findDomains(ips: string[], known: string[], names: Names): Promise<string[]> {
  const heard = await inTurn(ips.slice(0, MOST_IPS), AT_ONCE, (ip) => names.reverse(ip).catch(() => []));
  const all = [...known.map(clean), ...heard.flat().map(domainOf)];
  return [...new Set(all)].filter((domain) => domain && !notHome.test(domain)).slice(0, MOST_DOMAINS);
}

export const labelsOf = (id: string, finds: Finds[]): string[] => {
  const given = finds.flatMap(({ names = [] }) => names).map(clean);
  const label = id.replaceAll('-', '');
  return [...new Set([...given, id, label])];
};

export async function findNames(labels: string[], domains: string[], names: Names): Promise<Map<string, string>> {
  const bare = labels.filter((label) => !label.includes('.'));
  const full = labels.filter((label) => label.includes('.') && !label.endsWith('.local'));
  const local = [...labels.filter((label) => label.endsWith('.local')), ...bare.map((label) => `${label}.local`)];
  const asked = [...full, ...bare, ...domains.flatMap((domain) => bare.map((label) => `${label}.${domain}`))];
  const [heard, answers] = await Promise.all([
    names.hear([...new Set(local)]).catch(() => new Map<string, string>()),
    inTurn([...new Set(asked)], AT_ONCE, async (name) => ({
      name,
      ip: (await names.find(name).catch(() => [])).find(isNear),
    })),
  ]);
  const found = new Map(answers.flatMap(({ name, ip }) => (ip ? [[name, ip] as const] : [])));
  for (const [name, ip] of heard) if (isNear(ip)) found.set(name, ip);
  return found;
}
