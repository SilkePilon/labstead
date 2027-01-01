import { useMemo } from 'react';
import { useItems } from '../../live/hooks';
import { useGains } from '../gains';

export function useCameras() {
  const { items, state } = useItems('camera');
  const targets = useMemo(
    () =>
      items
        .filter(({ detections }) => detections !== undefined)
        .map(({ id }) => ({ kind: 'camera', id, field: 'detections' })),
    [items.map(({ id, detections }) => `${id}${detections === undefined}`).join()],
  );
  const day = useGains(targets);
  const today = useGains(targets, 'today');
  const byType = new Map<string, number>();
  for (const { type, count } of items.flatMap((camera) => camera.byType ?? []))
    byType.set(type, (byType.get(type) ?? 0) + count);
  const countOf = (id: string) => {
    const camera = items.find((one) => one.id === id);
    if (camera?.detections === undefined) return undefined;
    const typed = camera.byType?.reduce((sum, { count }) => sum + count, 0) ?? 0;
    const gained = today.total('camera', id, 'detections');
    return gained === null ? typed || camera.detections : Math.max(gained, typed);
  };
  const hoursOf = (id: string) => day.hours('camera', id, 'detections');
  const hours = Array.from({ length: 24 }, (_, hour) =>
    targets.reduce((sum, { id }) => sum + (hoursOf(id)[hour] ?? 0), 0),
  );
  return {
    list: items,
    state,
    offline: items.filter((camera) => camera.state === 'offline'),
    latest: [...items].sort((a, b) => (b.detectedAt ?? 0) - (a.detectedAt ?? 0))[0],
    types: [...byType].sort((a, b) => b[1] - a[1]),
    total: items.reduce((sum, { id }) => sum + (countOf(id) ?? 0), 0),
    known: targets.length > 0,
    loading: state === 'loading' || day.loading || today.loading,
    from: day.from,
    hours,
    hoursOf,
    countOf,
  };
}
