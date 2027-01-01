import type { Draft, issue } from '@labstead/sdk';
import type { Any } from './api.ts';

const KEY = 'broken';
const NAMED = 3;

export interface Broken {
  id: string;
  name: string;
  count: number;
  titles: string[];
  reason: string;
  link?: string;
  level?: 'look' | 'bad';
}

const listText = (titles: string[], count: number) => {
  const shown = titles.slice(0, NAMED);
  const more = count - shown.length;
  return [...shown, ...(more > 0 ? [`${more} more`] : [])].join(', ');
};

export async function issuesOf(lab: Any, found: Broken[]): Promise<Draft<typeof issue>[]> {
  const open = found.filter(({ count }) => count > 0);
  const before = (await lab.keep.get<Record<string, number>>(KEY)) ?? {};
  const since = Object.fromEntries(open.map(({ id }) => [id, before[id] ?? Date.now()]));
  if (Object.keys(since).join() !== Object.keys(before).join()) await lab.keep.set(KEY, since);
  return open.map(({ id, name, count, titles, reason, link, level = 'look' }) => ({
    id,
    name,
    count,
    link,
    level,
    why: [reason, listText(titles, count)].filter(Boolean).join(': '),
    since: since[id]!,
  }));
}
