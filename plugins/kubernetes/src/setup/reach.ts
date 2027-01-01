import type { Reach } from '@labstead/sdk';
import { theCluster } from '../live/cluster.ts';

export function reachClasses(): Partial<Record<Reach, string>> {
  const { ingressClasses } = theCluster().snapshot;
  const found: Partial<Record<Reach, string>> = {};
  for (const { name, controller, standard } of ingressClasses) {
    const reach: Reach =
      /tailscale/.test(controller) || /tailscale/.test(name)
        ? 'private'
        : /cloudflare|ngrok/.test(`${controller} ${name}`)
          ? 'public'
          : 'local';
    if (!found[reach] || standard) found[reach] = name;
  }
  return found;
}
