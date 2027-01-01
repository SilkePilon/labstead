import { openPlugin, reply, series } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:6767', key: 'test' };
const english = { name: 'English', code2: 'en', code3: 'eng', forced: false, hi: false };
const dutch = { name: 'Dutch', code2: 'nl', code3: 'nld', forced: true, hi: false };
const episode = {
  seriesTitle: 'Pioneer One',
  episode_number: '1x4',
  episodeTitle: 'Triangular Diplomacy',
  missing_subtitles: [english, dutch],
  sonarrSeriesId: 1,
  sonarrEpisodeId: 4,
  sceneName: null,
  tags: [],
  seriesType: 'standard',
};
const movie = { title: 'Big Buck Bunny', missing_subtitles: [english], radarrId: 1, sceneName: null, tags: [] };
const answers = {
  'GET /api/system/status': { data: { bazarr_version: '1.6.3' } },
  'GET /api/episodes/wanted': { data: [episode], total: 120 },
  'GET /api/movies/wanted': { data: [movie], total: 1 },
  'GET /api/system/health': { data: [{ object: '/media', issue: 'This path does not exist' }] },
  'GET /api/providers': {
    data: [
      { name: 'podnapisi', status: 'Good', retry: '-' },
      { name: 'opensubtitlescom', status: 'ConfigurationError', retry: 'in 12 hours' },
    ],
  },
  'GET /api/system/jobs': { data: [{ job_id: 4, status: 'completed' }] },
  'PATCH /api/episodes/subtitles': '',
  'PATCH /api/movies/subtitles': '',
};
const open = (more = {}) => openPlugin(folder, { answers: { ...answers, ...more }, fields });

test('shows what has no subtitles and which provider is paused', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Bazarr', version: '1.6.3' });
  const { missing, stat, issue } = await plugin.collect();
  expect(missing).toMatchObject([
    { id: 'episode-4', note: 'Season 1, episode 4', reason: 'No English or Dutch forced subtitles', type: 'series' },
    { id: 'movie-1', name: 'Big Buck Bunny', reason: 'No English subtitles', type: 'movie' },
  ]);
  expect(stat).toMatchObject([{ value: 120 }, { value: 1 }]);
  expect(issue!.map(({ name }) => name)).toEqual(['Bazarr: /media', 'Bazarr: Provider opensubtitlescom is paused']);
});

test('waits for the search and tells what it found', async () => {
  await using plugin = await open({
    'GET /api/episodes/wanted': series(
      { data: [episode], total: 1 },
      { data: [episode], total: 1 },
      { data: [{ ...episode, missing_subtitles: [dutch] }], total: 1 },
    ),
    'GET /api/system/jobs': series(
      { data: [{ job_id: 4, status: 'completed' }] },
      { data: [{ job_id: 5, status: 'running' }] },
      { data: [{ job_id: 5, status: 'completed' }] },
    ),
  });
  await plugin.collect('wanted');
  expect((await plugin.act('search', 'episode-4')).notes).toEqual(['Found 1 of 2']);
  expect(plugin.changes).toMatchObject([
    { method: 'PATCH', query: { episodeid: '4', seriesid: 1, language: 'en', forced: 'False', hi: 'False' } },
    { method: 'PATCH', query: { language: 'nl', forced: 'True' } },
  ]);
});

test('works with an older version without jobs, and passes on why a file cannot be saved', async () => {
  await using plugin = await open({ 'GET /api/system/jobs': reply(404) });
  await plugin.collect('wanted');
  expect((await plugin.act('search', 'movie-1')).notes).toEqual(['No subtitles found']);
  plugin.answer('PATCH /api/movies/subtitles', reply(409, 'Unable to save'));
  await expect(plugin.act('search', 'movie-1')).rejects.toThrow('Bazarr cannot save the file');
});

test('works when nothing is missing, and says what is wrong', async () => {
  const none = { data: [], total: 0 };
  await using plugin = await open({
    'GET /api/episodes/wanted': none,
    'GET /api/movies/wanted': none,
    'GET /api/system/health': { data: [] },
    'GET /api/providers': { data: [] },
  });
  expect(await plugin.collect()).toMatchObject({ missing: [], issue: [] });
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
  plugin.break(undefined);
  plugin.answer('GET /api/system/status', '<html>');
  await expect(plugin.test()).rejects.toThrow('There is no Bazarr at this address');
});
