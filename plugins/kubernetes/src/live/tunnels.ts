import { type AnyLab, listAll } from '../api/client.ts';
import type { Raw } from '../api/objects.ts';
import { resources } from '../api/resources.ts';
import type { TunnelRule } from '../read/routes.ts';
import type { Snapshot } from './cluster.ts';

export async function readTunnels(lab: AnyLab, { deployments, daemonSets }: Snapshot): Promise<TunnelRule[]> {
  const spaces = new Set(
    [...deployments, ...daemonSets]
      .filter(({ containers }) => containers.some(({ image }) => /cloudflared/.test(image)))
      .map(({ space }) => space),
  );
  const rules: TunnelRule[] = [];
  for (const space of spaces) {
    const maps = await listAll(lab, resources.configMaps, { space }).catch(() => []);
    for (const text of maps.flatMap(({ data }) => Object.values(data ?? {}))) {
      if (!/^\s*ingress:/m.test(text) || !/hostname:/.test(text)) continue;
      const config = await lab.yaml.parse<Raw>(text).catch(() => undefined);
      for (const { hostname, service } of config?.ingress ?? []) if (hostname) rules.push({ host: hostname, service });
    }
  }
  return rules;
}
