import type { Draft, issue } from '@labstead/sdk';
import type { Any } from '../_media/api.ts';

const SINCE = 'since';

export async function openSince(lab: Any, found: Omit<Draft<typeof issue>, 'since'>[]): Promise<Draft<typeof issue>[]> {
  const before = (await lab.keep.get<Record<string, number>>(SINCE)) ?? {};
  const since = Object.fromEntries(found.map(({ id }) => [id, before[id] ?? Date.now()]));
  if (Object.keys(since).join() !== Object.keys(before).join()) await lab.keep.set(SINCE, since);
  return found.map((one) => ({ ...one, since: since[one.id]! }));
}
