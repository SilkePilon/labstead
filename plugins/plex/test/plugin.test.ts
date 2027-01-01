import { fixture, openPlugin, reply, series } from '@labstead/kit/test';
import { expect, test } from 'vitest';

type Row = Record<string, any>;
const DAY = 86_400;
const fields = { address: 'http://192.0.2.10:32400', token: 'test' };
const recorded = await fixture(new URL('fixtures/plex.json', import.meta.url));
const SESSIONS = 'GET /status/sessions';
const box = (more: Row) => ({ MediaContainer: { size: 1, ...more } });

const open = (answers: Row = {}) => {
  const kept = Object.entries(recorded).filter(([key]) => !(key.split('?')[0]! in answers));
  return openPlugin(new URL('..', import.meta.url), { fields, answers: { ...Object.fromEntries(kept), ...answers } });
};

const session = (more: Row = {}) => ({
  ...{ sessionKey: '1', key: '/library/metadata/2', ratingKey: '2', type: 'movie', title: 'Sintel' },
  ...{ duration: 600_000, viewOffset: 30_000 },
  Player: { product: 'Plex Web', platform: 'Firefox', title: 'Firefox', state: 'playing' },
  Session: { id: 'abc', bandwidth: 4000, location: 'lan' },
  User: { id: '1', title: 'Alex' },
  Media: [{ videoResolution: '720', selected: true, Part: [{ Stream: [{ streamType: 1, codec: 'h264' }] }] }],
  ...more,
});

test('connects, and names what is wrong', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ name: 'Alex', version: '1.43.6.11212', same: expect.any(String) });
  plugin.answer('GET /', reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.answer('GET /', box({ friendlyName: 'media' }));
  plugin.answer(SESSIONS, reply(403));
  await expect(plugin.test()).rejects.toThrow(/does not own the server/);
  plugin.answer('GET /identity', '<html></html>');
  await expect(plugin.test()).rejects.toThrow('There is no Plex at this address');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});

test('shows recorded streams', async () => {
  await using plugin = await open();
  const { stream } = await plugin.collect('streams');
  const tv = stream!.find(({ device }) => device === 'Living room TV');
  expect(tv).toMatchObject({
    ...{ name: 'Sintel', type: 'movie', screen: 'tv', paused: false, quality: '4K', method: 'direct' },
    ...{ video: 'HEVC', audio: 'Dolby Digital 5.1', length: 600_006, bandwidth: 116_625, cannot: ['stop'] },
  });
  expect(stream!.find(({ device }) => device === 'Phone')).toMatchObject({ paused: true, position: 60_000 });
});

test('tells why a stream is converted', async () => {
  const work = { sourceVideoCodec: 'hevc', videoCodec: 'h264', videoDecision: 'transcode', audioDecision: 'copy' };
  const all = [
    work,
    { ...work, sourceVideoCodec: 'h264' },
    { videoDecision: 'copy', audioDecision: 'transcode' },
    { ...work, subtitleDecision: 'burn' },
    { videoDecision: 'copy', audioDecision: 'copy' },
  ];
  const Metadata = all.map((TranscodeSession, index) =>
    session({ Session: { id: `${index}`, bandwidth: 4000 }, TranscodeSession }),
  );
  await using plugin = await open({ [SESSIONS]: box({ Metadata }) });
  const { stream } = await plugin.collect('streams');
  expect(stream!.map(({ method, reason }) => reason ?? method)).toEqual([
    'HEVC video is converted to H.264',
    'Lower quality or limited bandwidth',
    'Audio format not supported by the device',
    'Subtitles are put into the video',
    'direct',
  ]);
  expect(stream![0]).toMatchObject({ user: 'Alex', quality: '720p', bandwidth: 500_000, screen: 'web', cannot: [] });
});

test('names episodes, music and live television', async () => {
  const Metadata = [
    session({ type: 'episode', title: 'Two', grandparentTitle: 'Pioneer One', parentIndex: 1, index: 2 }),
    session({
      ...{ Session: { id: 'b' }, type: 'track', title: 'Moss', parentTitle: 'Moss', grandparentTitle: 'Aune' },
      Media: [{ bitrate: 900, Part: [{ Stream: [{ streamType: 2, codec: 'flac', channels: 2, bitrate: 900 }] }] }],
    }),
    session({ Session: { id: 'c' }, live: '1', title: 'News' }),
  ];
  await using plugin = await open({ [SESSIONS]: box({ Metadata }) });
  expect((await plugin.collect('streams')).stream).toMatchObject([
    { name: 'Pioneer One', note: 'Season 1, episode 2', type: 'series' },
    { name: 'Moss', note: 'Moss, Aune', type: 'music', quality: 'FLAC', bandwidth: 112_500 },
    { name: 'News', type: 'live' },
  ]);
});

test('stops a stream, also on an old server, and names a missing Plex Pass', async () => {
  const stop = '/status/sessions/terminate';
  await using plugin = await open({ [SESSIONS]: box({ Metadata: [session()] }), [`POST ${stop}`]: '' });
  await plugin.collect('streams');
  await plugin.act('stop', 'stream:abc', { message: 'Restart' });
  expect(plugin.changes).toMatchObject([{ path: stop, query: { sessionId: 'abc', reason: 'Restart' } }]);
  plugin.answer(`POST ${stop}`, reply(404));
  plugin.answer(`GET ${stop}`, '');
  await plugin.act('stop', 'stream:abc');
  expect(plugin.sent.filter(({ path }) => path === stop).at(-1)).toMatchObject({
    method: 'GET',
    query: { sessionId: 'abc', reason: 'Stopped' },
  });
  plugin.answer(`POST ${stop}`, reply(403));
  await expect(plugin.act('stop', 'stream:abc')).rejects.toThrow(/needs Plex Pass/);
});

test('shows scans, runs and stops one', async () => {
  const section = { key: '1', type: 'movie', title: 'Movies', scannedAt: 1_798_780_000, refreshing: false };
  const Setting = [
    { id: 'ScheduledLibraryUpdatesEnabled', value: true },
    { id: 'ScheduledLibraryUpdateInterval', value: 3600 },
  ];
  await using plugin = await open({
    'GET /library/sections': series(
      box({ Directory: [section] }),
      box({ Directory: [{ ...section, refreshing: true }] }),
      box({ Directory: [section] }),
    ),
    'GET /:/prefs': box({ Setting }),
    'GET /activities': box({ Activity: [{ progress: 40, Context: { librarySectionID: '1' } }] }),
    'POST /library/sections/1/refresh': '',
    'DELETE /library/sections/1/refresh': '',
  });
  const { job } = await plugin.collect('jobs');
  expect(job).toMatchObject([
    { name: 'Scan Movies', state: 'succeeded', enabled: true, every: 3_600_000, lastAt: 1_798_780_000_000 },
  ]);
  await plugin.act('run', 'job:1');
  await plugin.act('stop', 'job:1');
  expect(plugin.changes.map(({ method, path }) => `${method} ${path}`)).toEqual([
    'POST /library/sections/1/refresh',
    'DELETE /library/sections/1/refresh',
  ]);
});

test('measures libraries and counts what was added', async () => {
  await using plugin = await open();
  const { folder, stat, event, unused, update } = await plugin.collect();
  expect(folder).toMatchObject([
    { name: 'Movies', type: 'movies', items: 3, size: 245_847_805, path: '/media/movies' },
    { name: 'Series', type: 'series', items: 1, size: 29_557_368 },
    { name: 'Music', type: 'music', items: 2 },
  ]);
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['movies', 3],
    ['series', 1],
    ['episodes', 3],
    ['albums', 2],
    ['songs', 4],
  ]);
  expect(event!.map(({ name }) => name)).toContain('Pioneer One, season 1');
  expect([unused, update]).toEqual([[], []]);
});

test('finds what nobody of the home played for a year', async () => {
  const now = Math.floor(Date.now() / 1000);
  const movie = (id: string, size: number) => ({
    ...{ ratingKey: id, key: `/library/metadata/${id}`, type: 'movie', title: id, addedAt: now - 900 * DAY },
    Media: [{ Part: [{ size }] }],
  });
  const played = (id: string, days: number) => ({
    ...{ key: `/library/metadata/${id}`, ratingKey: id, type: 'movie', title: id, viewedAt: now - days * DAY },
  });
  await using plugin = await open({
    'GET /library/sections': box({ Directory: [{ key: '1', type: 'movie', title: 'Movies' }] }),
    'GET /library/sections/1/all': box({ Metadata: [movie('Old', 5e9), movie('Never', 3e9), movie('Fresh', 4e9)] }),
    'GET /status/sessions/history/all': box({ Metadata: [played('Fresh', 4), played('Old', 600)] }),
    [SESSIONS]: box({}),
  });
  expect((await plugin.collect('library')).unused).toMatchObject([{ id: 'unplayed-movies', items: 2, size: 8e9 }]);
});

test('tells about a new version', async () => {
  const Release = [{ state: 'available', version: '1.44.0.11300-abc', added: 'Something', fixed: 'Something else' }];
  await using plugin = await open({ 'GET /updater/status': box({ Release, checkedAt: 1_798_780_000 }) });
  expect((await plugin.collect('update')).update).toMatchObject([
    { state: 'ready', installed: '1.43.6.11212', available: '1.44.0.11300', notes: 'Something\nSomething else' },
  ]);
});
