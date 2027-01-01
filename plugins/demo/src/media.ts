import type { Draft } from '@labstead/sdk';
import type { download, missing, release, request, stream } from '@labstead/sdk/kinds';
import { lastIndex, momentOf } from './cycles.ts';
import { dice, level, pick, seedOf } from './noise.ts';
import { sessionRate, sessionsAt } from './sessions.ts';
import { DAY, dayOf, FIRST_DAY, HOUR, MINUTE, SECOND, startOfDay } from './time.ts';
import { GB, type World } from './world.ts';

type Sort = 'movie' | 'series' | 'music';

export const streams = (world: World): Draft<typeof stream>[] =>
  sessionsAt(world.time)
    .filter(({ id }) => !world.is('stream', id))
    .map(({ id, seat, title, from }) => ({
      id,
      name: title.name,
      app:
        title.type === 'music' && world.apps.some((app) => app.id === 'navidrome')
          ? 'navidrome'
          : world.home.media.server,
      type: title.type,
      user: seat.user,
      device: seat.device,
      screen: seat.screen,
      paused: false,
      position: world.time - from,
      length: title.minutes * MINUTE,
      quality: seat.quality,
      method: seat.converts ? 'transcoding' : 'direct',
      reason: seat.converts,
      bandwidth: sessionRate(id, world.time),
      video: seat.video,
      audio: seat.audio,
      subtitles: seat.screen === 'tv' ? 'English' : undefined,
      note: title.note,
    }));

const loads: { name: string; note: string; type: Sort; size: number }[] = [
  { name: 'Spring', note: '4K movie', type: 'movie', size: 14.2 },
  { name: 'Tears of Steel', note: '4K movie', type: 'movie', size: 18.4 },
  { name: 'Distant Station', note: 'Season 2, episode 4', type: 'series', size: 2.6 },
  { name: 'Moss', note: 'Album, Aune', type: 'music', size: 0.4 },
  { name: 'Coffee Run', note: 'Movie', type: 'movie', size: 4.4 },
  { name: 'Salt Letters', note: 'Season 1, episode 6', type: 'series', size: 3.1 },
];
const lanes = [
  { id: 'a', every: 48 * MINUTE, busy: 0.94, offset: 1 },
  { id: 'b', every: 75 * MINUTE, busy: 0.9, offset: 4 },
  { id: 'c', every: 110 * MINUTE, busy: 0.6, offset: 2 },
];
const stuck: { id: string; name: string; note: string; type: Sort; size: number; progress: number; problem: string }[] =
  [
    {
      id: 'caminandes',
      name: 'Caminandes',
      note: 'Season 1, episode 7',
      type: 'series',
      size: 1.1,
      progress: 100,
      problem: 'Episode match uncertain',
    },
    { id: 'agent', name: 'Agent 327', note: 'Movie', type: 'movie', size: 6.1, progress: 7, problem: 'No seeders' },
  ];
const laneAt = (time: number, lane: (typeof lanes)[number]) => {
  const index = Math.floor((time - FIRST_DAY) / lane.every);
  const from = FIRST_DAY + index * lane.every;
  return {
    index,
    from,
    length: lane.every * lane.busy,
    load: loads[(((index + lane.offset) % loads.length) + loads.length) % loads.length]!,
  };
};
const speedOf = (id: string, mean: number, time: number) =>
  level(`download.${id}`, mean, time, { rhythm: 'night', follows: 0.15, sway: 0.25, jitter: 0.25, bursts: 0.8 });
export const downloadAt = (world: World, id: string, time: number) => {
  const lane = lanes.find((one) => id.startsWith(`${one.id}-`));
  if (!lane) return 0;
  const { index, from, length, load } = laneAt(time, lane);
  const paused = world.store.get<boolean>(`paused:download:${id}`);
  if (id !== `${lane.id}-${index}` || time - from >= length || (paused?.value && time >= paused.at)) return 0;
  return speedOf(id, (load.size * GB) / (length / SECOND), time);
};
export const downloads = (world: World): Draft<typeof download>[] => {
  const { time, home } = world;
  const app = home.media.downloads;
  const running = lanes.flatMap((lane): Draft<typeof download>[] => {
    const { index, from, length, load } = laneAt(time, lane);
    const id = `${lane.id}-${index}`;
    if (time - from >= length || world.is('download', id)) return [];
    const mean = (load.size * GB) / (length / SECOND);
    const paused = world.store.get<boolean>(`paused:download:${id}`);
    const until = paused?.value ? paused.at : time;
    const part = Math.min(0.999, (until - from) / length);
    return [
      {
        id,
        name: load.name,
        app,
        state: paused?.value ? 'stopped' : 'running',
        type: load.type,
        note: load.note,
        progress: part * 100,
        size: load.size * GB,
        speed: paused?.value ? 0 : speedOf(id, mean, time),
        timeLeft: paused?.value ? undefined : length * (1 - part),
        addedAt: from,
      },
    ];
  });
  const waiting = lanes.slice(0, 1).map((lane): Draft<typeof download> => {
    const { index, from, load } = laneAt(time + lane.every, lane);
    return {
      id: `${lane.id}-${index}`,
      name: load.name,
      app,
      state: 'scheduled',
      type: load.type,
      note: load.note,
      progress: 0,
      size: load.size * GB,
      addedAt: from - lane.every,
    };
  });
  const broken = stuck
    .filter(({ id }) => !world.is('download', id))
    .map(
      ({ size, ...one }): Draft<typeof download> => ({
        ...one,
        app,
        state: 'failed',
        size: size * GB,
        speed: 0,
        addedAt: startOfDay(dayOf(time) - 3) + 20 * HOUR,
      }),
    );
  return [...running, ...broken, ...waiting.filter(({ id }) => !world.is('download', id))];
};
export const downloadSpeed = (world: World) => downloads(world).reduce((sum, { speed = 0 }) => sum + speed, 0);

const wanted: {
  id: string;
  name: string;
  type: Sort;
  reason: string;
  note?: string;
  days: number;
  cannot?: string[];
}[] = [
  {
    id: 'elephants',
    name: 'Elephants Dream',
    type: 'movie',
    reason: 'Only 720p available',
    note: '4K requested',
    days: -420,
  },
  {
    id: 'hollow',
    name: 'Hollow Sun',
    type: 'music',
    reason: 'No results',
    note: 'Album',
    days: -60,
    cannot: ['accept'],
  },
  { id: 'hero', name: 'Hero', type: 'movie', reason: 'Wrong language', days: -240, cannot: ['accept'] },
  {
    id: 'laundromat',
    name: 'Cosmos Laundromat',
    type: 'series',
    reason: 'Not released',
    note: 'Season 3, episode 1',
    days: 13,
  },
];
export const missings = (world: World): Draft<typeof missing>[] =>
  wanted
    .filter(({ id }) => !world.is('missing', id))
    .map(({ days, ...one }) => ({
      ...one,
      app: one.type === 'series' ? world.home.media.series : world.home.media.movies,
      releasedAt: startOfDay(dayOf(world.time) + days),
      searchedAt: world.store.get(`search:${one.id}`)?.at ?? world.time - (world.time % (6 * HOUR)),
    }));

const coming: [name: string, note: string, type: Sort][] = [
  ['Cosmos Laundromat', 'Season 2, episode', 'series'],
  ['Distant Station', 'Season 3, episode', 'series'],
  ['Low Tide', 'Album, Vervain', 'music'],
  ['Sprite Fright', 'Movie', 'movie'],
  ['Salt Letters', 'Season 2, episode', 'series'],
  ['Amber Valley', '4K movie', 'movie'],
  ['Caminandes', 'Season 2, episode', 'series'],
];
export const releases = (world: World): Draft<typeof release>[] => {
  const today = dayOf(world.time);
  return Array.from({ length: 12 }, (_, ahead) => today + ahead).flatMap((day): Draft<typeof release>[] => {
    if (dice(seedOf('release'), day) < 0.28) return [];
    const [name, note, type] = coming[((day % coming.length) + coming.length) % coming.length]!;
    const id = `release-${day}`;
    if (world.is('release', id)) return [];
    const releasedAt = startOfDay(day) + pick([8, 10, 20, 21, 23], seedOf('release.hour'), day) * HOUR;
    return [
      {
        id,
        name,
        app: type === 'series' ? world.home.media.series : world.home.media.movies,
        type,
        note: type === 'series' ? `${note} ${1 + (Math.floor(day / 7) % 8)}` : note,
        releasedAt,
        allDay: type === 'music',
        wanted: world.store.has(`want:${id}`) || type === 'series',
        available: releasedAt < world.time - 2 * HOUR,
      },
    ];
  });
};

const wishes: [name: string, type: Sort, size: number, note: string][] = [
  ['Big Buck Bunny', 'movie', 6, 'Movie'],
  ['Wing It!', 'movie', 3, 'Movie'],
  ['Grid', 'music', 0.5, 'Album, Kasper Lind'],
  ['Northern Signal', 'movie', 12, '4K movie'],
  ['Paper Harbor', 'series', 22, 'Season 1'],
];
const requestCycle = { every: 2.3 * DAY, first: FIRST_DAY - 0.2 * DAY, jitter: DAY };
export const requests = (world: World): Draft<typeof request>[] => {
  const newest = lastIndex('request', requestCycle, world.time);
  return Array.from({ length: 6 }, (_, back) => newest - back).map((index, back) => {
    const [name, type, size, note] = wishes[((index % wishes.length) + wishes.length) % wishes.length]!;
    const id = `request-${index}`;
    const decided = world.store.get<'approved' | 'declined'>(`decided:${id}`)?.value;
    return {
      id,
      name,
      app: world.home.media.requests,
      state: decided ?? (back < 3 ? 'pending' : dice(seedOf(id), 1) < 0.85 ? 'approved' : 'declined'),
      type,
      user: pick(['Sam', 'Kim', 'Robin'], seedOf(id), 2),
      requestedAt: momentOf('request', requestCycle, index),
      size: size * GB,
      note,
    };
  });
};
