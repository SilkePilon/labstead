import { read, readIfAllowed } from './api.ts';
import { memory } from './memory.ts';
import type { ProxmoxLab } from './options.ts';
import type { Resource, StatusEntry } from './shapes.ts';

export async function loadBasics(lab: ProxmoxLab): Promise<{ quorate: boolean }> {
  const [resources, status, answer] = await Promise.all([
    read<Resource[]>(lab, '/cluster/resources'),
    readIfAllowed<StatusEntry[]>(lab, '/cluster/status'),
    memory.version ? { version: memory.version } : read<{ version: string }>(lab, '/version'),
  ]);
  const cluster = status?.find((entry) => entry.type === 'cluster');
  memory.resources = resources;
  memory.members = (status ?? []).filter((entry) => entry.type === 'node');
  memory.cluster = cluster?.name;
  memory.version = answer.version;
  return { quorate: cluster ? Boolean(cluster.quorate) : true };
}

let first: Promise<unknown> | undefined;
export async function ready(lab: ProxmoxLab): Promise<void> {
  if (memory.resources.length > 0) return;
  first ??= loadBasics(lab).finally(() => {
    first = undefined;
  });
  await first;
}
