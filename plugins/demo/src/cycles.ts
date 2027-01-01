import { dice, seedOf } from './noise.ts';
import { DAY } from './time.ts';

export interface Cycle {
  every: number;
  first: number;
  jitter?: number;
}

export const momentOf = (name: string, { every, first, jitter = 0 }: Cycle, index: number) =>
  Math.round(first + index * every + jitter * (dice(seedOf(name), index) - 0.5));

export function lastIndex(name: string, cycle: Cycle, time: number): number {
  let index = Math.floor((time - cycle.first) / cycle.every) + 1;
  while (momentOf(name, cycle, index) > time) index--;
  return index;
}

export function momentsBetween(name: string, cycle: Cycle, from: number, to: number): { index: number; at: number }[] {
  const moments: { index: number; at: number }[] = [];
  for (let index = lastIndex(name, cycle, to); ; index--) {
    const at = momentOf(name, cycle, index);
    if (at < from) return moments;
    moments.push({ index, at });
  }
}

export interface Release {
  index: number;
  releasedAt: number;
}
export interface Track {
  every: number;
  released: number;
  waits: number;
}

const trackCycle = ({ every, released }: Track, now: number): Cycle => ({
  every: every * DAY,
  first: now - released * DAY,
});

export const latestRelease = (id: string, track: Track, firstDay: number, time: number): Release => {
  const cycle = trackCycle(track, firstDay);
  const index = lastIndex(id, cycle, time);
  return { index, releasedAt: momentOf(id, cycle, index) };
};
export const installsOf = (id: string, track: Track, firstDay: number, from: number, to: number) =>
  momentsBetween(id, trackCycle(track, firstDay), from - track.waits * DAY, to - track.waits * DAY).map(
    ({ index, at }) => ({
      index,
      at: at + track.waits * DAY,
    }),
  );
