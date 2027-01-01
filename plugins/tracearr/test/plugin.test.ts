import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

type Row = Record<string, any>;
const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:3000', key: 'test' };
const recorded = await fixture(new URL('fixtures/v3.5.json', import.meta.url));
const open = (answers: Row = {}, more: Row = {}) =>
  openPlugin(folder, { fields, answers: { ...recorded, ...answers }, ...more });
const HEALTH = 'GET /api/v1/public/health';
const STREAMS = 'GET /api/v1/public/streams';
const HISTORY = 'GET /api/v1/public/history?pageSize=30';
const VIOLATIONS = 'GET /api/v1/public/violations?pageSize=50';
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

const session = (more: Row = {}) => ({
  ...{ id: 'a', username: 'sam', mediaTitle: 'First', mediaType: 'episode', showTitle: 'Moss', state: 'playing' },
  ...{ seasonNumber: 2, episodeNumber: 3, startedAt: ago(60_000), progressMs: 1000, durationMs: 5000 },
  ...{ player: 'Living room', platform: 'Roku', bitrate: 8000, isTranscode: false, resolution: '1080p' },
  ...{ sourceVideoCodec: 'HEVC', sourceAudioCodec: 'EAC3', sourceAudioChannels: 6, ...more },
});
const seen = (more: Row = {}) => ({
  ...{ kind: 'stream', id: 'x', name: 'Moss', note: 'Season 2, episode 3', user: 'sam', session: 'server/1' },
  ...{ from: [{ plugin: 'plex', connection: 'plex', id: 'x' }], ...more },
});

test('connects', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ version: '3.5.0' });
});

test('says what is wrong with the connection', async () => {
  await using plugin = await open({ [HEALTH]: reply(401) });
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  for (const other of [reply(404), '<html></html>']) {
    plugin.answer(HEALTH, other);
    await expect(plugin.test()).rejects.toThrow('There is no Tracearr 1.4.6 or newer at this address');
  }
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});

test('shows recorded streams', async () => {
  await using plugin = await open();
  const { stream, stat, issue } = await plugin.collect();
  expect(stream).toHaveLength(3);
  expect(stream!.find(({ name }) => name === 'Sintel (2010)')).toMatchObject({
    ...{ quality: '4K', video: 'HEVC, HDR', audio: 'Dolby Digital 5.1', screen: 'tv', method: 'direct' },
    ...{ device: 'Living room TV', length: 600_006 },
  });
  expect(stat).toMatchObject([
    { id: 'plays', value: 3 },
    { id: 'users', value: 2 },
  ]);
  expect(issue).toEqual([]);
});

test('tells how a stream is converted', async () => {
  const video = { isTranscode: true, videoDecision: 'transcode', streamVideoCodec: 'h264' };
  await using plugin = await open({
    [STREAMS]: {
      data: [
        session(video),
        session({ ...video, id: 'b', transcodeInfo: { reasons: ['SubtitleCodecNotSupported'] } }),
        session({ id: 'c', state: 'paused' }),
        session({ id: 'd', state: 'stopped' }),
        session({ id: 'e', mediaType: 'track', mediaTitle: 'Aune', albumName: 'Moss', artistName: 'Vervain' }),
      ],
    },
  });
  const { stream } = await plugin.collect('streams');
  expect(stream).toMatchObject([
    {
      ...{ name: 'Moss', note: 'Season 2, episode 3', type: 'series', screen: 'tv', bandwidth: 1_000_000 },
      ...{ method: 'transcoding', reason: 'HEVC video is converted to H.264' },
    },
    { reason: 'Subtitles not supported by the device' },
    { id: 'c', paused: true, audio: 'Dolby Digital+ 5.1' },
    { id: 'e', type: 'music', note: 'Moss, Vervain' },
  ]);
  expect(stream).toHaveLength(4);
});

test('takes the session of the same stream that a media server shows', async () => {
  await using plugin = await open(
    {
      [STREAMS]: {
        data: [session({ startedAt: ago(1000) }), session({ id: 'b', username: 'alex' }), session({ id: 'c' })],
      },
    },
    { seen: { stream: [seen(), seen({ id: 'y', user: 'kim', device: 'Living room', session: 'server/2' })] } },
  );
  const { stream } = await plugin.collect('streams');
  expect(stream!.map(({ id, session: found }) => [id, found])).toEqual([
    ['a', 'server/1'],
    ['b', 'server/2'],
    ['c', undefined],
  ]);
});

test('waits with a new stream until the media server had time to show it', async () => {
  await using plugin = await open({ [STREAMS]: { data: [session({ startedAt: ago(1000) })] } });
  expect((await plugin.collect('streams')).stream).toEqual([]);
  plugin.answer(STREAMS, { data: [session({ startedAt: ago(11_000) })] });
  expect((await plugin.collect('streams')).stream).toHaveLength(1);
});

test('shows what was watched, broken rules and servers that are gone', async () => {
  const violation = { id: 'v', severity: 'high', acknowledged: false, createdAt: ago(1000), serverName: 'Plex' };
  const rule = { rule: { name: 'Max 2 concurrent streams' }, user: { username: 'sam' } };
  await using plugin = await open({
    [HISTORY]: {
      data: [
        {
          ...session({ isTranscode: true, startedAt: '2026-12-31T20:00:00Z', stoppedAt: '2026-12-31T21:00:00Z' }),
          ...{ user: { username: 'sam' }, durationMs: 3000, totalDurationMs: 5000, progressMs: 4000 },
        },
        session({ stoppedAt: null }),
      ],
    },
    [HEALTH]: {
      servers: [
        { id: '1', name: 'Plex', online: false },
        { id: '2', name: 'Old', online: false, historical: true },
      ],
    },
    [VIOLATIONS]: {
      data: [
        { ...violation, ...rule },
        { ...violation, ...rule, id: 'w', acknowledged: true },
        { ...violation, ...rule, id: 'z', severity: 'low' },
      ],
    },
  });
  const { play, issue } = await plugin.collect('plays', 'issues');
  expect(play).toMatchObject([
    { name: 'Moss', user: 'sam', took: 3000, progress: 80, method: 'transcoding', at: Date.UTC(2026, 11, 31, 20) },
  ]);
  expect(issue).toMatchObject([
    { name: 'Plex not reachable from Tracearr', level: 'bad' },
    { id: 'violation-v', name: 'Max 2 concurrent streams', why: 'sam on Plex', level: 'look' },
  ]);
  expect(issue).toHaveLength(2);
});

test('stops a stream with a message', async () => {
  await using plugin = await open();
  const [{ id }] = (await plugin.collect('streams')).stream!;
  plugin.answer(`POST /api/v1/public/streams/${id}/terminate`, { success: true });
  await plugin.act('stop', id, { message: 'Maintenance' });
  expect(plugin.changes).toMatchObject([{ body: { reason: 'Maintenance' } }]);
  plugin.answer(`POST /api/v1/public/streams/${id}/terminate`, reply(500, { error: 'No Plex Pass' }));
  await expect(plugin.act('stop', id)).rejects.toMatchObject({ code: 'service' });
});
