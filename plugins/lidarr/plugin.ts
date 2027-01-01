import type { Row } from '../_arr/api.ts';
import { many, timeOf } from '../_arr/api.ts';
import { defineArr } from '../_arr/define.ts';

export default defineArr({
  id: 'lidarr',
  name: 'Lidarr',
  what: 'Artists, missing albums and downloads',
  popular: 66,
  about: 'Shows the queue, missing and upcoming albums, the size of every artist and problems, and searches again.',
  api: '/api/v1',
  images: [
    'lscr.io/linuxserver/lidarr',
    'linuxserver/lidarr',
    'ghcr.io/linuxserver/lidarr',
    'ghcr.io/home-operations/lidarr',
    'ghcr.io/hotio/lidarr',
    'ghcr.io/binhex/arch-lidarr',
    'binhex/arch-lidarr',
  ],
  charts: ['lidarr'],
  port: 8686,
  env: 'LIDARR',
  docs: 'https://wiki.servarr.com/lidarr/settings#security',
  type: 'music',
  folder: { type: 'music', name: 'Music', one: 'artist', more: 'artists' },
  holder: {
    key: 'artist',
    id: 'artistId',
    ids: 'artistIds',
    list: '/artist',
    unknown: 'UnknownArtist',
    nameOf: ({ artistName }) => artistName,
    countsOf: ({ statistics }) => [Number(statistics?.albumCount ?? 0), Number(statistics?.trackFileCount ?? 0)],
  },
  piece: {
    key: 'album',
    id: 'albumId',
    ids: 'albumIds',
    monitor: '/album/monitor',
    search: 'AlbumSearch',
    searchAll: 'MissingAlbumSearch',
    more: 'albums',
    textOf: (album, artist) => ({ name: album.title, note: artist.artistName }),
    manyOf: (albums) => many(albums.length, 'album'),
    pageOf: ({ foreignAlbumId }) => (foreignAlbumId ? `/album/${foreignAlbumId}` : '/wanted/missing'),
    dateOf: ({ releaseDate }) => timeOf(releaseDate),
    datesOf: ({ releaseDate }) => {
      const at = timeOf(releaseDate);
      return at ? [{ at, allDay: true }] : [];
    },
  },
  stats: (artists) => [
    { id: 'artists', name: 'Artists', value: artists.length, unit: 'artists', order: 1 },
    {
      id: 'albums',
      name: 'Albums',
      value: artists.reduce((sum, { counts: [albums = 0] }) => sum + albums, 0),
      unit: 'albums',
      order: 2,
    },
    {
      id: 'tracks',
      name: 'Tracks',
      value: artists.reduce((sum, { counts: [, tracks = 0] }) => sum + tracks, 0),
      unit: 'tracks',
      order: 3,
    },
  ],
  importOf: (file, [row]) => {
    const artistId = file.artist?.id ?? row?.artistId;
    const albumId = file.album?.id ?? row?.albumId;
    const trackIds: number[] = (file.tracks ?? []).map(({ id }: Row) => id);
    if (!artistId || !albumId || !trackIds.length) return undefined;
    const { path, albumReleaseId, quality, releaseGroup, indexerFlags = 0, disableReleaseSwitching = false } = file;
    return {
      path,
      artistId,
      albumId,
      albumReleaseId,
      trackIds,
      quality,
      releaseGroup,
      indexerFlags,
      disableReleaseSwitching,
    };
  },
});
