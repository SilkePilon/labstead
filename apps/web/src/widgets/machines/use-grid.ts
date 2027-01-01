import { useMemo } from 'react';
import { useTone } from '../../dither/charts';
import { mix, toHex } from '../../dither/engine';
import { HOUR, useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import { useSeries } from '../../live/series';
import { serverNow } from '../../live/time';

const HOURS = 24;
const CLEAN = 70;
export function useGrid() {
  const format = useFormat();
  const { items, state } = useItems('grid');
  const grid = items[0];
  const tint = useTone();
  const ahead = (grid?.forecast ?? []).filter(({ at }) => at > serverNow() - HOUR).slice(0, HOURS);
  const known = ahead.length > 1;
  const past = useSeries('grid', known ? undefined : grid?.id, 'renewable', HOURS * HOUR, HOURS);
  const hours = known
    ? ahead.map(({ at, renewable }) => ({ at, share: renewable as number | null }))
    : past.values.map((share, i) => ({ at: past.from + ((past.to - past.from) * i) / (HOURS - 1), share }));
  const now = known ? 0 : hours.length - 1;
  const best = hours.reduce<number>((high, { share }, i) => ((share ?? -1) > (hours[high]?.share ?? -1) ? i : high), 0);
  const quiet = useMemo(() => toHex(mix(tint, [21, 23, 24], 0.55)), [tint]);
  const stacks = hours.map(({ at, share }, i) => ({
    key: String(at),
    parts: [{ value: share ?? 0, tone: (share ?? 0) >= CLEAN ? '#5fb98d' : i === now ? 'tint' : quiet }],
  }));
  const hourText = (i: number) => format.clock(Math.floor((hours[i]?.at ?? 0) / HOUR) * HOUR);
  return { grid, state, hours, stacks, now, best, ahead: known, hourText };
}
