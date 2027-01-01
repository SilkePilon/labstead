import { useMemo } from 'react';
import { useLiveValue } from '../../live/feed';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { useSources } from '../source';

export type Download = ItemOf<'download'>;
export const isStuck = (load: Download) => load.problem !== undefined || load.state === 'failed';
const order: Record<Download['state'], number> = { failed: 0, running: 1, stopped: 2, scheduled: 3, succeeded: 4 };
const rank = (load: Download) => (isStuck(load) ? 0 : order[load.state]);
const byUrgency = (a: Download, b: Download) =>
  rank(a) - rank(b) ||
  (a.timeLeft ?? Number.MAX_SAFE_INTEGER) - (b.timeLeft ?? Number.MAX_SAFE_INTEGER) ||
  a.name.localeCompare(b.name);
const FLOOR = 250_000;

export function useDownloads() {
  const { items, state } = useItems('download');
  const sources = useSources(items);
  const read = useMemo(() => {
    const rows = [...items].sort(byUrgency);
    const open = rows.filter((load) => !isStuck(load) && load.state !== 'succeeded');
    return {
      rows,
      open,
      stuck: rows.filter(isStuck).length,
      paused: open.length > 0 && open.every((load) => load.state === 'stopped'),
      timed: open.some(({ speed, state: now }) => speed !== undefined || now !== 'running'),
      speed: rows.reduce((sum, { speed = 0 }) => sum + speed, 0),
      left: open.reduce((sum, { size = 0, progress }) => sum + size * (1 - progress / 100), 0),
      part: open.length ? open.reduce((sum, { progress }) => sum + progress, 0) / open.length / 100 : 0,
    };
  }, [items]);
  const { feed } = useLiveValue('downloads speed', state === 'ready' ? read.speed : null, {
    past: read.open.map(({ id }) => ({ kind: 'download', id, field: 'speed' })),
    floor: FLOOR,
  });
  return { ...read, feed, state, sources };
}
