import { dice, level, pick, seedOf } from './noise.ts';
import { dayOf, HOUR, MINUTE, startOfDay } from './time.ts';

interface Title {
  name: string;
  note: string;
  type: 'movie' | 'series' | 'music';
  minutes: number;
}
const movies: Title[] = [
  ['Silver Orchard', 118],
  ['Northern Signal', 104],
  ['Hollow Frontier', 131],
  ['Paper Harbor', 96],
  ['The Quiet Meridian', 142],
  ['Winter Lantern', 109],
].map(([name, minutes]) => ({ name: name as string, note: '4K movie', type: 'movie', minutes: minutes as number }));
const episodes: Title[] = ['Low Tide', 'Cosmos Laundromat', 'Distant Station', 'Salt Letters'].flatMap((name, show) =>
  [1, 2, 3, 4, 5].map(
    (episode): Title => ({
      name,
      note: `Season ${1 + (show % 2)}, episode ${episode}`,
      type: 'series',
      minutes: 44 + ((show * 7 + episode * 3) % 16),
    }),
  ),
);
const cartoons: Title[] = [1, 2, 3, 4, 5, 6].map((episode) => ({
  name: 'Caminandes',
  note: `Season 1, episode ${episode}`,
  type: 'series',
  minutes: 23,
}));
const albums: Title[] = ['Vervain', 'Kasper Lind', 'Hollow Sun', 'Mira Vale'].map((name) => ({
  name: 'Slow Weather',
  note: `Album, ${name}`,
  type: 'music',
  minutes: 52,
}));

interface Seat {
  id: string;
  user: string;
  device: string;
  screen: 'tv' | 'phone' | 'tablet' | 'laptop' | 'speaker';
  hour: number;
  chance: number;
  titles: Title[];
  count: number;
  quality: string;
  rate: number;
  video?: string;
  audio: string;
  converts?: string;
}
const seats: Seat[] = [
  {
    id: 'living-tv',
    user: 'Sam',
    device: 'Living room TV',
    screen: 'tv',
    hour: 19.8,
    chance: 0.93,
    titles: movies,
    count: 2,
    quality: '4K',
    rate: 31,
    video: 'HEVC, HDR',
    audio: 'TrueHD 7.1',
  },
  {
    id: 'phone',
    user: 'Kim',
    device: 'Phone',
    screen: 'phone',
    hour: 20.3,
    chance: 0.74,
    titles: episodes,
    count: 3,
    quality: '720p',
    rate: 4,
    video: 'H.264',
    audio: 'AAC stereo',
    converts: 'Bandwidth limit on mobile data',
  },
  {
    id: 'kids-tablet',
    user: 'Kids',
    device: 'Kids tablet',
    screen: 'tablet',
    hour: 17.8,
    chance: 1,
    titles: cartoons,
    count: 6,
    quality: '1080p',
    rate: 6.2,
    video: 'H.264',
    audio: 'AAC stereo',
  },
  {
    id: 'kitchen',
    user: 'Alex',
    device: 'Kitchen speaker',
    screen: 'speaker',
    hour: 7.6,
    chance: 0.7,
    titles: albums,
    count: 3,
    quality: 'FLAC',
    rate: 0.9,
    audio: 'FLAC stereo',
  },
  {
    id: 'laptop',
    user: 'Alex',
    device: 'Laptop',
    screen: 'laptop',
    hour: 12.4,
    chance: 0.4,
    titles: episodes,
    count: 1,
    quality: '1080p',
    rate: 9,
    video: 'H.264',
    audio: 'AAC stereo',
  },
  {
    id: 'office',
    user: 'Robin',
    device: 'Office speaker',
    screen: 'speaker',
    hour: 9.2,
    chance: 1,
    titles: albums,
    count: 10,
    quality: 'FLAC',
    rate: 0.9,
    audio: 'FLAC stereo',
  },
  {
    id: 'sunroom-tv',
    user: 'Sam',
    device: 'Sunroom TV',
    screen: 'tv',
    hour: 9.4,
    chance: 1,
    titles: episodes,
    count: 15,
    quality: '1080p',
    rate: 11,
    video: 'H.264',
    audio: 'AC3 5.1',
  },
  {
    id: 'bedroom-tv',
    user: 'Robin',
    device: 'Bedroom TV',
    screen: 'tv',
    hour: 22.6,
    chance: 1,
    titles: movies,
    count: 6,
    quality: '1080p',
    rate: 14,
    video: 'HEVC',
    audio: 'EAC3 5.1',
  },
  {
    id: 'attic',
    user: 'Kim',
    device: 'Attic laptop',
    screen: 'laptop',
    hour: 23.1,
    chance: 1,
    titles: episodes,
    count: 13,
    quality: '720p',
    rate: 4,
    video: 'H.264',
    audio: 'AAC stereo',
    converts: 'Browser cannot play HEVC',
  },
];

export interface Session {
  id: string;
  seat: Seat;
  title: Title;
  from: number;
  until: number;
}
const known = new Map<number, Session[]>();
function sessionsOf(day: number): Session[] {
  const ready = known.get(day);
  if (ready) return ready;
  const list = seats.flatMap((seat) => {
    const seed = seedOf(seat.id);
    if (dice(seed, day) > seat.chance) return [];
    let at = startOfDay(day) + (seat.hour + (dice(seed + 1, day) - 0.5) * 0.8) * HOUR;
    return Array.from({ length: seat.count }, (_, index): Session => {
      const title = pick(seat.titles, seed + 2, day * 7 + index);
      const from = Math.round(at);
      at += title.minutes * MINUTE;
      return { id: `${seat.id}-${day}-${index}`, seat, title, from, until: from + title.minutes * MINUTE };
    });
  });
  if (known.size > 200) known.clear();
  known.set(day, list);
  return list;
}
export const sessionsAt = (time: number): Session[] => {
  const day = dayOf(time);
  return [...sessionsOf(day - 1), ...sessionsOf(day)].filter(({ from, until }) => from <= time && time < until);
};
export const transcoding = (time: number) => sessionsAt(time).filter(({ seat }) => seat.converts !== undefined).length;
const rateOf = ({ id, seat }: Session, time: number) =>
  level(`stream.${id}`, seat.rate, time, { rhythm: 'flat', sway: 0.12, jitter: seat.video ? 0.3 : 0.08 });
export const sessionRate = (id: string, time: number) => {
  const found = sessionsAt(time).find((session) => session.id === id);
  return found ? rateOf(found, time) * 125_000 : 0;
};
export const streamRate = (time: number) => sessionsAt(time).reduce((sum, one) => sum + rateOf(one, time), 0);
