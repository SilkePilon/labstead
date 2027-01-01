import { HostError, type Source } from '@labstead/sdk';
import { type AnyLab, clear } from '../../kubernetes/src/api/client.ts';
import { pathOf } from '../../kubernetes/src/api/resources.ts';
import { problemOf } from './items.ts';
import { type LonghornVolume, longhorn, readStorage } from './objects.ts';

export interface Target {
  id: string;
  name: string;
  from?: Source[];
}

async function find(lab: AnyLab, item: Target): Promise<LonghornVolume> {
  const ids = new Set([item.id, ...(item.from ?? []).map(({ id }) => id)]);
  const { volumes } = await readStorage(lab);
  const found = volumes.find(({ claim, name }) => (claim && ids.has(claim)) || ids.has(`longhorn/${name}`));
  if (!found) throw new HostError('missing', `${item.name} is not a Longhorn volume`);
  return found;
}

export async function rebuild(lab: AnyLab, { item }: { item: Target }): Promise<string | undefined> {
  const one = await find(lab, item);
  if (one.state !== 'attached') throw new HostError('input', 'Copies are only rebuilt while an app uses the volume');
  const failed = one.copies.filter(({ mode }) => mode === 'failed');
  const good = one.copies.filter(({ mode }) => mode === 'ok');
  if (good.length === 0) throw new HostError('input', 'There is no healthy copy to rebuild from');
  if (one.copies.some(({ mode }) => mode === 'rebuilding')) return 'A copy is already rebuilding';
  if (failed.length === 0) {
    if (good.length >= one.wanted) return 'All copies are healthy';
    throw new HostError('input', problemOf(one) ?? 'There is no place for another copy');
  }
  for (const copy of failed) await clear(lab.delete(pathOf(longhorn.replicas, copy.space, copy.name)));
  for (let turn = 0; turn < 60; turn++) {
    await lab.sleep(2000);
    const now = await find(lab, item);
    if (now.robustness === 'healthy' || now.copies.some(({ mode }) => mode === 'rebuilding')) return undefined;
  }
  throw new HostError('service', problemOf(await find(lab, item)) ?? 'No new copy has started');
}

export async function remove(lab: AnyLab, { item }: { item: Target }): Promise<void> {
  const one = await find(lab, item);
  if (one.claim || one.disk || one.state !== 'detached') throw new HostError('input', `${item.name} is in use`);
  await clear(lab.delete(pathOf(longhorn.volumes, one.space, one.name)));
}

export async function copies(
  lab: AnyLab,
  item: Target,
): Promise<{ machine: string; state: string; progress?: number }[]> {
  const names = { ok: 'Healthy', rebuilding: 'Rebuilding', failed: 'Failed', stopped: 'Stopped' } as const;
  return (await find(lab, item)).copies.map(({ node, mode, progress }) => ({
    machine: node || 'None',
    state: names[mode],
    ...(progress === undefined ? {} : { progress }),
  }));
}
