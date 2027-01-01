import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

type Row = Record<string, any>;
const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:3000', key: 'test' };
const recorded = await fixture(new URL('fixtures/v1.json', import.meta.url));
const open = (answers: Row = {}) => openPlugin(folder, { fields, answers: { ...recorded, ...answers } });
const PLAYS = 'GET /stats/getPlaybackActivity?page=1&size=25';
const LOGS = 'GET /logs/getLogs';

test('connects', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ version: '1.1.12' });
});

test('says what is wrong with the connection', async () => {
  await using plugin = await open({ 'GET /api/getconfig': reply(403, 'Invalid API key') });
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.answer('GET /auth/isConfigured', { state: 1, version: '1.1.12' });
  await expect(plugin.test()).rejects.toThrow('Jellystat is not connected to a media server yet');
  for (const other of [reply(404), '<html></html>']) {
    plugin.answer('GET /auth/isConfigured', other);
    await expect(plugin.test()).rejects.toThrow('There is no Jellystat at this address');
  }
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});

test('shows recorded streams with the id that Jellyfin has too', async () => {
  await using plugin = await open();
  const { stream, play, stat, job } = await plugin.collect();
  expect(stream).toHaveLength(2);
  expect(stream!.find(({ paused }) => !paused)).toMatchObject({
    ...{ name: 'Sintel (2010)', quality: '4K', video: 'HEVC, HDR', screen: 'tv', cannot: ['stop'] },
    session: expect.stringMatching(/^[0-9a-f]{32}\/[0-9a-f]{32}$/),
  });
  expect(play).toMatchObject([{ name: 'Sintel (2010)', took: 47_000, method: 'direct' }]);
  expect(stat).toMatchObject([{ id: 'plays', value: 1 }, { id: 'hours' }]);
  expect(job).toMatchObject([
    { id: 'full', state: 'succeeded', every: 86_400_000, nextAt: expect.any(Number) },
    { id: 'recent', state: 'scheduled', every: 3_600_000 },
  ]);
});

test('names the episode of a series, and adds up the hours', async () => {
  await using plugin = await open({
    [PLAYS]: {
      results: [
        {
          ...{ Id: 'a', SeriesName: 'Moss', NowPlayingItemName: 'First', SeasonNumber: 2, EpisodeNumber: 3 },
          ...{ EpisodeId: 'e', PlaybackDuration: 600, ActivityDateInserted: '2026-12-31T20:10:00Z' },
          ...{ PlayMethod: 'Transcode (Video)', UserName: 'sam' },
        },
      ],
    },
    'GET /stats/getViewsOverTime?days=30': {
      stats: [
        { Key: 'Dec 31, 2026', Movies: { count: 2, duration: 180 }, Series: { count: 1, duration: 60 } },
        { Key: 'Jan 01, 2027', Movies: { count: 1, duration: 60 } },
      ],
    },
  });
  const { play, stat } = await plugin.collect('plays', 'counts');
  expect(play).toMatchObject([
    {
      ...{ name: 'Moss', note: 'Season 2, episode 3', type: 'series', method: 'transcoding', took: 600_000 },
      at: Date.UTC(2026, 11, 31, 20),
    },
  ]);
  expect(stat!.map(({ value }) => value)).toEqual([4, 5]);
});

test('runs a sync, and shows one that failed', async () => {
  await using plugin = await open({ 'GET /sync/beginPartialSync': 'done' });
  await plugin.collect('jobs');
  await plugin.act('run', 'job:recent');
  expect(plugin.sent.map(({ path }) => path)).toContain('/sync/beginPartialSync');
  plugin.answer('GET /sync/beginPartialSync', reply(500, 'Recently Added Items Sync already running'));
  await expect(plugin.act('run', 'job:recent')).rejects.toMatchObject({ code: 'service' });
  plugin.answer(LOGS, [
    { Name: 'Full Jellyfin Sync', Result: 'Failed', TimeRun: '2026-12-31T20:10:00Z' },
    { Name: 'Recently Added Sync', Result: 'Running', TimeRun: '2026-12-31T20:10:00Z' },
  ]);
  expect((await plugin.collect('jobs')).job).toMatchObject([
    { state: 'failed', problem: 'Jellystat could not read the media server' },
    { state: 'running', cannot: ['run'] },
  ]);
});

test('works without streams and plays', async () => {
  await using plugin = await open({ 'GET /proxy/getSessions': [], [PLAYS]: { results: [] }, [LOGS]: [] });
  expect(await plugin.collect('streams', 'plays')).toMatchObject({ stream: [], play: [] });
  plugin.answer('GET /proxy/getSessions', { code: 'ECONNREFUSED' });
  await expect(plugin.collect('streams')).rejects.toMatchObject({ code: 'answer' });
});
