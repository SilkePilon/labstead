import { app, type Draft, part } from '@labstead/sdk';
import type { AnyLab } from '../api/client.ts';

export interface Piece {
  kind: string;
  space: string;
  name: string;
}
export type Links = Map<string, string[]>;
type AppLink = Draft<typeof app>;

const owners = (pod: string): string[] => {
  const parts = pod.split('-');
  return [parts.slice(0, -2).join('-'), parts.slice(0, -1).join('-'), pod].filter(Boolean);
};
const workloads = new Set(['Deployment', 'StatefulSet', 'DaemonSet', 'Cluster', 'VirtualMachine', 'Pod', 'Rollout']);

export async function linkApps(lab: AnyLab, sets: Map<string, { name: string; pieces: Piece[] }>): Promise<Links> {
  const [apps, parts] = await Promise.all([lab.items(app), lab.items(part)]);
  const local = (item: { id: string; from?: { id: string; plugin: string }[] }) =>
    item.from?.find(({ plugin }) => plugin === 'kubernetes')?.id;
  const idOf = new Map(apps.map((item) => [item.id, local(item)]));
  const ids = new Set([...idOf.values()].filter((id) => id !== undefined));
  const byWorkload = new Map<string, string>();
  for (const item of parts) {
    const id = item.app && idOf.get(item.app);
    const [space, pod] = local(item)?.split('/') ?? [];
    if (id && pod) for (const name of owners(pod)) byWorkload.set(`${space}/${name}`, id);
  }
  const links: Links = new Map();
  for (const [key, { name, pieces }] of sets) {
    const found = new Set<string>();
    for (const piece of pieces.filter(({ kind }) => workloads.has(kind))) {
      const id = `${piece.space}/${piece.name}`;
      const prefix = [...ids].filter((one) => id.startsWith(`${one}-`)).sort((a, b) => b.length - a.length)[0];
      const hit =
        byWorkload.get(id) ??
        (ids.has(id) ? id : ids.has(`${piece.space}/${name}`) ? `${piece.space}/${name}` : prefix);
      if (hit) found.add(hit);
    }
    if (found.size > 0) links.set(key, [...found]);
  }
  return links;
}

export const linkItems = (links: Links, more: (key: string) => Partial<AppLink> | undefined): AppLink[] => {
  const apps = new Map<string, AppLink>();
  for (const [key, ids] of links)
    for (const id of ids) if (!apps.has(id)) apps.set(id, { id, gitops: key, ...more(key) } as AppLink);
  return [...apps.values()];
};
