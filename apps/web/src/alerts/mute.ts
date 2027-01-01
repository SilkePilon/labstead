import { DAY, HOUR } from '../format';
import { run } from '../live/call';
import { useList, useSettings } from '../live/hooks';
import { serverNow } from '../live/time';

export const spans: [label: string, length: number][] = [
  ['1 hour', HOUR],
  ['8 hours', 8 * HOUR],
  ['1 day', DAY],
  ['1 week', 7 * DAY],
];
export const mute = (id: string | null, length: number | null) =>
  run('alerts.mute', { id, until: length === null ? null : serverNow() + length });
export function useMutes() {
  const mutes = new Map(useList('mutes').map(({ id, until }) => [id, until]));
  const all = useSettings().alerts.muted ?? 0;
  return { mutes, all: all > serverNow() ? all : null };
}
