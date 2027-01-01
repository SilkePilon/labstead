import type { Draft, route } from '@labstead/sdk';

type Protection = Draft<typeof route>['protection'];
export interface AccessApp {
  type?: string;
  domain?: string;
  self_hosted_domains?: string[];
  destinations?: { type?: string; uri?: string }[];
  policies?: { decision?: string }[];
}
export interface Rule {
  pattern: RegExp;
  weight: number;
  isOpen: boolean;
}

const protecting = new Set(['self_hosted', 'ssh', 'vnc', 'rdp']);
const escaped = (text: string) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '[^/]*');

export function rulesOf(apps: AccessApp[]): Rule[] {
  return apps
    .filter(({ type }) => protecting.has(type ?? ''))
    .flatMap(({ domain, self_hosted_domains: domains, destinations, policies = [] }) => {
      const listed = destinations?.flatMap(({ type, uri }) => (uri && type !== 'private' ? [uri] : []));
      const places = listed?.length ? listed : domains?.length ? domains : domain ? [domain] : [];
      const isOpen = policies.length > 0 && policies.every(({ decision }) => decision === 'bypass');
      return places.map((place) => {
        const clean = place
          .replace(/^https?:\/\//, '')
          .replace(/\/+$/, '')
          .toLowerCase();
        return { pattern: new RegExp(`^${escaped(clean)}(/|$)`), weight: clean.replaceAll('*', '').length, isOpen };
      });
    })
    .sort((a, b) => b.weight - a.weight);
}

export function protectionOf(rules: Rule[] | undefined, place: string): Protection {
  if (!rules) return undefined;
  const found = rules.find(({ pattern }) => pattern.test(place.toLowerCase()));
  return found && !found.isOpen ? 'single' : 'none';
}
