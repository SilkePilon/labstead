import type { Draft, route } from '@labstead/sdk';
import type { Any } from '../../_media/api.ts';

type Protection = NonNullable<Draft<typeof route>['protection']>;
interface Rule {
  domain?: string | string[];
  policy?: string;
  resources?: unknown;
  methods?: unknown;
  query?: unknown;
  networks?: unknown;
}

const protections: Record<string, Protection> = { bypass: 'none', one_factor: 'password', two_factor: 'twoFactor' };
const isWhole = ({ resources, methods, query, networks }: Rule) => !resources && !methods && !query && !networks;
const isOneHost = (host: string) => /^[a-z0-9.-]+$/i.test(host);

export async function readRules(lab: Any, text: string): Promise<Map<string, Protection>> {
  const found = new Map<string, Protection>();
  if (!text.trim()) return found;
  const { access_control: control } = await lab.yaml.parse<{ access_control?: { rules?: Rule[] } }>(text);
  for (const rule of control?.rules ?? []) {
    const protection = protections[rule.policy ?? ''];
    if (!protection || !isWhole(rule)) continue;
    for (const host of [rule.domain ?? []].flat()) {
      const name = host.toLowerCase();
      if (isOneHost(name) && !found.has(name)) found.set(name, protection);
    }
  }
  return found;
}
