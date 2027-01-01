import type { Row } from '../_arr/api.ts';
import { many, timeOf } from '../_arr/api.ts';
import { defineArr } from '../_arr/define.ts';

const placeOf = ({ seasonNumber, episodeNumber }: Row) =>
  seasonNumber === 0 ? `Special ${episodeNumber}` : `Season ${seasonNumber}, episode ${episodeNumber}`;

export default defineArr({
  id: 'sonarr',
  name: 'Sonarr',
  what: 'Missing episodes and downloads',
  popular: 81,
  about: 'Shows the queue, missing and upcoming episodes, the size of every series and problems, and searches again.',
  api: '/api/v3',
  images: [
    'lscr.io/linuxserver/sonarr',
    'linuxserver/sonarr',
    'ghcr.io/linuxserver/sonarr',
    'ghcr.io/home-operations/sonarr',
    'ghcr.io/hotio/sonarr',
    'ghcr.io/binhex/arch-sonarr',
    'binhex/arch-sonarr',
  ],
  charts: ['sonarr'],
  port: 8989,
  env: 'SONARR',
  docs: 'https://wiki.servarr.com/sonarr/settings#security',
  type: 'series',
  folder: { type: 'series', name: 'Series', one: 'series', more: 'series' },
  holder: {
    key: 'series',
    id: 'seriesId',
    ids: 'seriesIds',
    list: '/series',
    unknown: 'UnknownSeries',
    nameOf: ({ title }) => title,
    countsOf: ({ statistics }) => [Number(statistics?.episodeFileCount ?? 0)],
  },
  piece: {
    key: 'episode',
    id: 'episodeId',
    ids: 'episodeIds',
    monitor: '/episode/monitor',
    search: 'EpisodeSearch',
    searchAll: 'MissingEpisodeSearch',
    more: 'episodes',
    textOf: (episode, series) => ({ name: series.title, note: placeOf(episode) }),
    manyOf: (episodes) => {
      const seasons = new Set(episodes.map(({ seasonNumber }) => seasonNumber));
      const count = many(episodes.length, 'episode');
      return seasons.size === 1 ? `Season ${[...seasons][0]}, ${count}` : count;
    },
    pageOf: (_episode, { titleSlug }) => (titleSlug ? `/series/${titleSlug}` : '/wanted/missing'),
    dateOf: ({ airDateUtc }) => timeOf(airDateUtc),
    datesOf: ({ airDateUtc }) => {
      const at = timeOf(airDateUtc);
      return at ? [{ at, allDay: false }] : [];
    },
  },
  stats: (series) => [
    { id: 'series', name: 'Series', value: series.length, unit: 'series', order: 1 },
    {
      id: 'episodes',
      name: 'Episodes',
      value: series.reduce((sum, { counts: [episodes = 0] }) => sum + episodes, 0),
      unit: 'episodes',
      order: 2,
    },
  ],
  importOf: (file, rows) => {
    const wanted = rows.map(({ episodeId }) => episodeId).filter(Boolean);
    const episodes: number[] = (file.episodes ?? []).map(({ id }: Row) => id);
    const seriesId = file.series?.id ?? rows[0]?.seriesId;
    const episodeIds = episodes.length ? episodes : wanted.length === 1 ? wanted : [];
    if (!seriesId || !episodeIds.length) return undefined;
    const { path, folderName, quality, languages, releaseGroup, indexerFlags = 0, releaseType } = file;
    return { path, folderName, seriesId, episodeIds, quality, languages, releaseGroup, indexerFlags, releaseType };
  },
});
