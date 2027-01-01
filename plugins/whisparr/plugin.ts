import type { Row } from '../_arr/api.ts';
import { many, timeOf } from '../_arr/api.ts';
import { defineArr } from '../_arr/define.ts';

export default defineArr({
  id: 'whisparr',
  name: 'Whisparr',
  what: 'Sites, missing scenes and downloads',
  popular: 34,
  about: 'Shows the queue, missing and upcoming scenes, the size of every site and problems, and searches again.',
  api: '/api/v3',
  only: { major: '2', why: 'Whisparr 3 has another API. This plugin works with version 2' },
  images: ['ghcr.io/hotio/whisparr', 'hotio/whisparr'],
  charts: ['whisparr'],
  port: 6969,
  env: 'WHISPARR',
  docs: 'https://github.com/Whisparr/Whisparr',
  type: 'other',
  folder: { type: 'videos', name: 'Videos', one: 'site', more: 'sites' },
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
    more: 'scenes',
    textOf: (scene, site) => ({ name: scene.title ?? site.title, note: site.title }),
    manyOf: (scenes) => many(scenes.length, 'scene'),
    pageOf: (_scene, { titleSlug }) => (titleSlug ? `/site/${titleSlug}` : '/wanted/missing'),
    dateOf: ({ releaseDate, airDateUtc }) => timeOf(releaseDate ?? airDateUtc),
    datesOf: ({ releaseDate, airDateUtc }) => {
      const at = timeOf(releaseDate ?? airDateUtc);
      return at ? [{ at, allDay: true }] : [];
    },
  },
  stats: (sites) => [
    { id: 'sites', name: 'Sites', value: sites.length, unit: 'sites', order: 1 },
    {
      id: 'scenes',
      name: 'Scenes',
      value: sites.reduce((sum, { counts: [scenes = 0] }) => sum + scenes, 0),
      unit: 'scenes',
      order: 2,
    },
  ],
  importOf: (file, rows) => {
    const wanted = rows.map(({ episodeId }) => episodeId).filter(Boolean);
    const scenes: number[] = (file.episodes ?? []).map(({ id }: Row) => id);
    const seriesId = file.series?.id ?? rows[0]?.seriesId;
    const episodeIds = scenes.length ? scenes : wanted.length === 1 ? wanted : [];
    if (!seriesId || !episodeIds.length) return undefined;
    const { path, folderName, quality, languages, releaseGroup, indexerFlags = 0, releaseType } = file;
    return { path, folderName, seriesId, episodeIds, quality, languages, releaseGroup, indexerFlags, releaseType };
  },
});
