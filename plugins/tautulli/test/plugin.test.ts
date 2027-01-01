import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

type Row = Record<string, any>;
const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:8181', key: 'test' };
const recorded = await fixture(new URL('fixtures/v2.19.json', import.meta.url));
const open = (answers: Row = {}) => openPlugin(folder, { fields, answers: { ...recorded, ...answers } });
const good = (data: unknown) => ({ response: { result: 'success', message: null, data } });
const bad = (message: string) => ({ response: { result: 'error', message, data: {} } });
const ACTIVITY = 'GET /api/v2?cmd=get_activity';
const INFO = 'GET /api/v2?cmd=get_tautulli_info';
const session = (more: Row = {}) => ({
  ...{ session_key: 9, state: 'playing', user: 'sam', friendly_name: 'Sam', view_offset: '1000', duration: '5000' },
  ...{ player: 'Living room', product: 'Plex for Roku', platform: 'Roku', rating_key: 4, bandwidth: '8000' },
  ...{ media_type: 'movie', title: 'Sintel', transcode_decision: 'direct play', ...more },
});

test('connects', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ version: '2.19.2' });
});

test('says what is wrong with the connection', async () => {
  await using plugin = await open({ [INFO]: reply(401, 'Invalid apikey') });
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.answer(INFO, bad('Invalid apikey'));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  for (const other of [reply(404), '<html></html>']) {
    plugin.answer(INFO, other);
    await expect(plugin.test()).rejects.toThrow('There is no Tautulli at this address');
  }
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});

test('shows recorded streams with the id that Plex has too', async () => {
  await using plugin = await open();
  const { stream, play, stat, issue } = await plugin.collect();
  expect(stream).toHaveLength(3);
  expect(stream!.find(({ name }) => name === 'Sintel')).toMatchObject({
    ...{ quality: '4K', method: 'direct', video: 'HEVC', audio: 'Dolby Digital 5.1', length: 600_006 },
    session: expect.stringMatching(/^[0-9a-f]{40}\/\d+$/),
  });
  expect(stream!.find(({ type }) => type === 'series')).toMatchObject({
    ...{ name: 'Pioneer One', note: 'Season 1, episode 2' },
  });
  expect(stat).toMatchObject([
    { id: 'plays', value: 2 },
    { id: 'hours', value: 0 },
    { id: 'users', value: 1 },
  ]);
  expect(play).toMatchObject([
    { name: 'Charge', user: 'Alex', type: 'movie', method: 'direct' },
    { name: 'Sintel', at: expect.any(Number), took: 10_000 },
  ]);
  expect(issue).toEqual([]);
});

test('tells how a stream is converted', async () => {
  const video = { transcode_decision: 'transcode', stream_video_decision: 'transcode', video_codec: 'hevc' };
  await using plugin = await open({
    [ACTIVITY]: good({
      sessions: [
        session({ ...video, stream_video_codec: 'h264', stream_video_full_resolution: '720p' }),
        session({ session_key: 10, state: 'paused', transcode_decision: 'copy' }),
        session({ session_key: 11, transcode_decision: 'transcode', stream_subtitle_decision: 'burn', live: 1 }),
        session({
          ...{ session_key: 12, media_type: 'track', title: 'Moss', parent_title: 'Moss', grandparent_title: 'Aune' },
          ...{ stream_audio_codec: 'mp3', stream_audio_bitrate: '320', stream_audio_channels: '2' },
        }),
      ],
    }),
  });
  const { stream } = await plugin.collect('streams');
  expect(stream).toMatchObject([
    {
      ...{ user: 'Sam', screen: 'tv', method: 'transcoding', quality: '720p', bandwidth: 1_000_000 },
      reason: 'HEVC video is converted to H.264',
    },
    { paused: true, method: 'direct' },
    { type: 'live', reason: 'Subtitles are put into the video' },
    { type: 'music', name: 'Moss', note: 'Moss, Aune', quality: 'MP3 320', audio: 'MP3 stereo' },
  ]);
  expect(stream![1]!.bandwidth).toBeUndefined();
});

test('stops a stream with a message, and says why it cannot', async () => {
  await using plugin = await open();
  await plugin.collect('streams');
  const [{ id }] = (await plugin.collect('streams')).stream!;
  const path = 'GET /api/v2';
  plugin.answer(`${path}?cmd=terminate_session&message=Maintenance&session_key=${id}`, good({}));
  await plugin.act('stop', id, { message: 'Maintenance' });
  expect(plugin.sent.at(-1)).toMatchObject({ query: { cmd: 'terminate_session', message: 'Maintenance' } });
  plugin.answer(`${path}?cmd=terminate_session&session_key=${id}`, bad('Failed to terminate session.'));
  await expect(plugin.act('stop', id)).rejects.toThrow('Failed to terminate session');
});

test('says when Plex is gone, and works without plays', async () => {
  await using plugin = await open({
    'GET /api/v2?cmd=server_status': good({ connected: false }),
    [ACTIVITY]: good({ stream_count: '0', sessions: [] }),
    'GET /api/v2?cmd=get_history&include_activity=0&length=25': good({ data: [] }),
    'GET /api/v2?cmd=get_home_stats&stat_id=top_users&stats_count=1000&time_range=30': good([]),
  });
  const { issue, stream, play, stat } = await plugin.collect();
  expect(issue).toMatchObject([{ level: 'bad', name: 'Plex not reachable from Tautulli' }]);
  expect([stream, play]).toEqual([[], []]);
  expect(stat!.map(({ value }) => value)).toEqual([0, 0, 0]);
});
