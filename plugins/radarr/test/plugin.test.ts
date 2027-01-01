import { expect, test } from 'vitest';
import { openArr, testArr } from '../../_arr/test/suite.ts';

const service = { plugin: 'radarr', api: '/api/v3' } as const;

testArr({
  ...service,
  version: '7.1.2.11103',
  list: '/movie',
  folder: 'movies',
  stuck: {
    id: '627c9582a78197b97f35164d6fb490bcb7627969',
    name: 'Cosmos Laundromat',
    search: 'MoviesSearch',
    ids: 'movieIds',
  },
  skip: { path: '/movie/editor', ids: 'movieIds' },
  played: 'Sintel',
});

test('shows the first release date that is still to come', async () => {
  const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  const movie = {
    id: 5,
    title: 'Next',
    year: 2027,
    titleSlug: '77',
    monitored: true,
    hasFile: false,
    inCinemas: day(-90),
    digitalRelease: day(4),
    physicalRelease: day(20),
  };
  await using plugin = await openArr(service, { answers: { 'GET /api/v3/calendar': [movie] } });
  expect((await plugin.collect('calendar')).release).toMatchObject([
    {
      name: 'Next',
      note: 'Digital release',
      allDay: true,
      releasedAt: Date.parse(movie.digitalRelease),
      link: 'http://192.0.2.10:8080/media/movie/77',
    },
  ]);
});

test('deletes only movies that are still unplayed', async () => {
  const old = '2020-01-01T00:00:00Z';
  const movie = (id: number, title: string) => ({ id, title, path: `/movies/${title}`, sizeOnDisk: 1e9, added: old });
  const played = (name: string, usedAt?: number) => ({ name, size: 1, usedAt });
  await using plugin = await openArr(service, {
    answers: {
      'GET /api/v3/movie': [movie(1, 'Old'), movie(2, 'Recent'), movie(3, 'Nowhere'), movie(4, 'Never')],
      'DELETE /api/v3/movie/editor': {},
    },
    seen: {
      folder: [
        {
          kind: 'folder',
          id: 'p',
          name: 'P',
          type: 'movies',
          size: 1,
          from: [{ plugin: 'player', connection: 'player', id: 'p' }],
          largest: [played('Old', Date.parse('2022-01-01')), played('Recent', Date.now()), played('Never')],
        },
      ],
    },
  });
  expect((await plugin.collect('library')).unused).toMatchObject([{ items: 2, size: 2e9 }]);
  plugin.answer('GET /api/v3/movie', [movie(1, 'Old'), { ...movie(4, 'Never'), added: new Date().toISOString() }]);
  expect((await plugin.act('remove', 'unused:unplayed')).notes).toEqual(['Deleted 1 movie']);
  expect(plugin.changes).toMatchObject([{ path: '/api/v3/movie/editor', body: { movieIds: [1], deleteFiles: true } }]);
});
