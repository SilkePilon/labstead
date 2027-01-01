import { useMemo } from 'react';
import { useItems } from '../../live/hooks';
import { type Lamp, useIsLit } from './use-lamp';

export const OTHER = 'Other';
const places = { group: 0, light: 1, plug: 2 };
const byName = (a: Lamp, b: Lamp) =>
  places[a.type ?? 'light'] - places[b.type ?? 'light'] || a.name.localeCompare(b.name, 'en', { numeric: true });
export const LAST = 1e6;
const placeOf = (lamps: readonly Lamp[]) => Math.min(...lamps.map(({ order }) => order ?? LAST));
export const nameIn = (room: string, name: string) => {
  if (!name.toLowerCase().startsWith(`${room.toLowerCase()} `)) return name;
  const rest = name.slice(room.length).trim();
  return rest.charAt(0).toUpperCase() + rest.slice(1);
};
export function useLights() {
  const { items, state } = useItems('light');
  const isLit = useIsLit();
  const read = useMemo(() => {
    const single = items.filter(({ type }) => type !== 'group');
    const real = single.filter(({ type }) => type !== 'plug');
    const counted = real.length ? real : single.length ? single : items;
    return {
      state,
      list: items,
      counted,
      rooms: [...Map.groupBy(items, (lamp) => lamp.room ?? OTHER)]
        .map(([name, lamps]) => ({ name, lamps: [...lamps].sort(byName) }))
        .sort(
          (a, b) =>
            Number(a.name === OTHER) - Number(b.name === OTHER) ||
            placeOf(a.lamps) - placeOf(b.lamps) ||
            a.name.localeCompare(b.name),
        ),
    };
  }, [items, state]);
  return { ...read, isLit, on: read.counted.filter(isLit).length };
}
