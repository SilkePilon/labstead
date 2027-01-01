import { timeOf } from '../_arr/api.ts';
import { defineArr } from '../_arr/define.ts';

export default defineArr({
  id: 'radarr',
  name: 'Radarr',
  what: 'Missing movies and downloads',
  popular: 80,
  about: 'Shows the queue, missing and upcoming movies, the size of every movie and problems, and searches again.',
  api: '/api/v3',
  images: [
    'lscr.io/linuxserver/radarr',
    'linuxserver/radarr',
    'ghcr.io/linuxserver/radarr',
    'ghcr.io/home-operations/radarr',
    'ghcr.io/hotio/radarr',
    'ghcr.io/binhex/arch-radarr',
    'binhex/arch-radarr',
  ],
  charts: ['radarr'],
  port: 7878,
  env: 'RADARR',
  docs: 'https://wiki.servarr.com/radarr/settings#security',
  type: 'movie',
  folder: { type: 'movies', name: 'Movies', one: 'movie', more: 'movies' },
  holder: {
    key: 'movie',
    id: 'movieId',
    ids: 'movieIds',
    list: '/movie',
    unknown: 'UnknownMovie',
    nameOf: ({ title }) => title,
    countsOf: ({ hasFile }) => [hasFile ? 1 : 0],
  },
  piece: {
    key: 'movie',
    id: 'movieId',
    ids: 'movieIds',
    monitor: '/movie/editor',
    search: 'MoviesSearch',
    searchAll: 'MissingMoviesSearch',
    more: 'movies',
    textOf: ({ title, year }) => ({
      name: title,
      note: year ? String(year) : undefined,
    }),
    manyOf: () => undefined,
    pageOf: ({ titleSlug, tmdbId }) => `/movie/${titleSlug ?? tmdbId}`,
    dateOf: ({ digitalRelease, physicalRelease, releaseDate, inCinemas, isAvailable }) => {
      const sold = [digitalRelease, physicalRelease].map(timeOf).filter((time) => time !== undefined);
      return sold.length
        ? Math.min(...sold)
        : (timeOf(releaseDate) ?? (isAvailable === false ? undefined : timeOf(inCinemas)));
    },
    datesOf: ({ digitalRelease, physicalRelease, inCinemas }) =>
      (
        [
          [digitalRelease, 'Digital release'],
          [physicalRelease, 'Disc release'],
          [inCinemas, 'In cinemas'],
        ] as const
      )
        .flatMap(([text, note]) => {
          const at = timeOf(text);
          return at ? [{ at, allDay: true, note }] : [];
        })
        .sort((a, b) => a.at - b.at),
  },
  stats: (movies) => [
    { id: 'movies', name: 'Movies', value: movies.length, unit: 'movies', order: 1 },
    {
      id: 'available',
      name: 'Available movies',
      value: movies.reduce((sum, { counts: [has = 0] }) => sum + has, 0),
      unit: 'movies',
      order: 2,
    },
  ],
  importOf: (file, [row]) => {
    const movieId = file.movie?.id ?? row?.movieId;
    if (!movieId) return undefined;
    const { path, folderName, quality, languages, releaseGroup, indexerFlags = 0 } = file;
    return { path, folderName, movieId, quality, languages, releaseGroup, indexerFlags };
  },
});
