import { fixture, openPlugin, reply, series } from '@labstead/kit/test';
import { describe, expect, test } from 'vitest';

type Row = Record<string, any>;
interface Case {
  plugin: 'jellyfin' | 'emby';
  version: string;
  old: string;
  reason: string;
  message: Row;
}

const DAY = 86_400_000;
const fields = { address: 'http://192.0.2.10:8096', key: 'test' };
const SESSIONS = 'GET /Sessions';

export async function openServer(id: string, answers: Row = {}, more: Row = {}) {
  const folder = new URL(`../../${id}/`, import.meta.url);
  const recorded = await fixture(new URL(`test/fixtures/${id}.json`, folder));
  const kept = Object.entries(recorded).filter(
    ([key]) => !Object.keys(answers).some((one) => key.split('?')[0] === one),
  );
  return openPlugin(folder, { fields, answers: { ...Object.fromEntries(kept), ...answers }, ...more });
}

const movie = { Type: 'Movie', Name: 'Sintel', Id: 'm', RunTimeTicks: 6_000_000_000, MediaStreams: [] };
const session = (more: Row = {}) => ({
  Id: 's',
  UserName: 'Alex',
  Client: 'Web',
  DeviceName: 'Firefox',
  SupportsRemoteControl: true,
  PlayState: { PositionTicks: 0, IsPaused: true, PlayMethod: 'DirectPlay' },
  NowPlayingItem: movie,
  ...more,
});

export function testServer({ plugin: id, version, old, reason, message }: Case): void {
  const open = (answers?: Row, more?: Row) => openServer(id, answers, more);

  describe(`${id}, shared behavior`, () => {
    test('connects', async () => {
      await using plugin = await open();
      expect(await plugin.test()).toMatchObject({ version, same: expect.stringMatching(/^[0-9a-f]{32}$/) });
    });

    test('shows who watches, on what and how', async () => {
      await using plugin = await open();
      const { stream } = await plugin.collect('streams');
      const of = (device: string, type: string) => stream!.find((one) => one.device === device && one.type === type);
      expect(stream).toHaveLength(4);
      expect(of('Living room TV', 'movie')).toMatchObject({
        name: expect.stringMatching(/^Sintel/),
        screen: 'tv',
        paused: false,
        method: 'direct',
        quality: '4K',
        video: 'HEVC, HDR',
        audio: 'Dolby Digital 5.1',
        length: 600_006,
      });
      expect(of('Firefox', 'movie')).toMatchObject({
        screen: 'web',
        method: 'transcoding',
        reason,
        video: 'H.264',
      });
      expect(of('Firefox', 'movie')!.bandwidth).toBeGreaterThan(300_000);
      expect(of('Phone', 'movie')).toMatchObject({ paused: true, position: 60_000, quality: '720p' });
      expect(of('Phone', 'movie')!.bandwidth).toBeUndefined();
      expect(of('Living room TV', 'music')).toMatchObject({ name: 'Moss', note: 'Moss, Aune', quality: 'MP3 192' });
    });

    test('names episodes, live television and watching together', async () => {
      const episode = { ...movie, Type: 'Episode', SeriesName: 'Pioneer One', ParentIndexNumber: 1, IndexNumber: 2 };
      const channel = { Type: 'TvChannel', Name: 'Channel 1', Id: 'c', CurrentProgram: { Name: 'News' } };
      await using plugin = await open({
        [SESSIONS]: [
          session({ NowPlayingItem: episode, AdditionalUsers: [{ UserName: 'Sam' }] }),
          session({ Id: 't', NowPlayingItem: channel, SupportsRemoteControl: false }),
          session({ Id: 'idle', NowPlayingItem: undefined }),
          session({ Id: 'theme', NowPlayingItem: { ...movie, ExtraType: 'ThemeSong' } }),
        ],
      });
      const { stream } = await plugin.collect('streams');
      expect(stream).toMatchObject([
        { name: 'Pioneer One', note: 'Season 1, episode 2', user: 'Alex, Sam', type: 'series', cannot: [] },
        { name: 'Channel 1', note: 'News', type: 'live', cannot: ['stop'] },
      ]);
    });

    test('calls a changed container direct, and a bandwidth limit by its name', async () => {
      const state = { PositionTicks: 0, PlayMethod: 'Transcode' };
      const video = { Type: 'Video', Codec: 'hevc', Width: 1920, Height: 800, BitRate: 8_000_000 };
      const item = { ...movie, MediaStreams: [video] };
      await using plugin = await open({
        [SESSIONS]: [
          session({
            PlayState: state,
            NowPlayingItem: item,
            TranscodingInfo: { IsVideoDirect: true, IsAudioDirect: true, TranscodeReasons: ['ContainerNotSupported'] },
          }),
          session({
            Id: 't',
            PlayState: state,
            NowPlayingItem: item,
            TranscodingInfo: {
              IsVideoDirect: false,
              VideoCodec: 'h264',
              Width: 1280,
              Height: 536,
              Bitrate: 4_000_000,
              TranscodeReasons: ['VideoCodecNotSupported', 'ContainerBitrateExceedsLimit'],
            },
          }),
        ],
      });
      const { stream } = await plugin.collect('streams');
      expect(stream).toMatchObject([
        { method: 'direct', quality: '1080p', bandwidth: 1_000_000 },
        { method: 'transcoding', quality: '720p', bandwidth: 500_000, reason: 'Bandwidth limit of the device' },
      ]);
      expect(stream![0]!.reason).toBeUndefined();
    });

    test('stops a stream, with a message first', async () => {
      await using plugin = await open({
        [SESSIONS]: [session()],
        'POST /Sessions/s/Message': '',
        'POST /Sessions/s/Playing/Stop': '',
      });
      await plugin.collect('streams');
      await plugin.act('stop', 'stream:s', { message: 'Restart in a minute' });
      expect(plugin.changes).toMatchObject([
        { path: '/Sessions/s/Message', ...message },
        { path: '/Sessions/s/Playing/Stop' },
      ]);
    });

    test('shows jobs, runs one and says why it failed', async () => {
      const task = (more: Row) => ({
        Id: 'scan',
        Key: 'RefreshLibrary',
        Name: 'Scan library',
        State: 'Idle',
        Triggers: [{ Type: 'DailyTrigger', TimeOfDayTicks: 108_000_000_000 }],
        LastExecutionResult: {
          Status: 'Completed',
          StartTimeUtc: '2026-12-31T03:00:00Z',
          EndTimeUtc: '2026-12-31T03:01:00Z',
        },
        ...more,
      });
      const failed = { LastExecutionResult: { Status: 'Failed', ErrorMessage: 'Disk is full\n at x' } };
      await using plugin = await open({
        'GET /ScheduledTasks': [task({}), task({ Id: 'clean', Key: 'DeleteCacheFiles' })],
        'GET /ScheduledTasks/scan': series(
          task({ State: 'Running', CurrentProgressPercentage: 40 }),
          task({}),
          task(failed),
        ),
        'POST /ScheduledTasks/Running/scan': '',
        'DELETE /ScheduledTasks/Running/scan': '',
      });
      const { job } = await plugin.collect('jobs');
      expect(job).toMatchObject([
        { id: 'scan', state: 'succeeded', enabled: true, schedule: '0 3 * * *', every: DAY, took: 60_000 },
      ]);
      await plugin.act('run', 'job:scan');
      await expect(plugin.act('run', 'job:scan')).rejects.toThrow(/^Disk is full$/);
      await plugin.act('stop', 'job:scan');
      expect(plugin.changes.map(({ method }) => method)).toEqual(['POST', 'POST', 'DELETE']);
    });

    test('measures libraries and remembers when a title was played', async () => {
      await using plugin = await open();
      const { folder, unused, stat, event } = await plugin.collect('library', 'counts', 'added');
      const series = folder!.find(({ type }) => type === 'series');
      expect(series).toMatchObject({ path: '/media/series', items: 1, largest: [{ size: 29_557_368 }] });
      expect(series!.largest[0].name).toMatch(/^Pioneer One/);
      const movies = folder!.find(({ type }) => type === 'movies');
      expect(movies!.largest.find(({ name }: Row) => /^Sintel/.test(name)).usedAt).toBeGreaterThan(1.7e12);
      expect(unused).toEqual([]);
      expect(stat).toContainEqual(expect.objectContaining({ id: 'movies', value: 3, unit: 'movies' }));
      expect(event!.map(({ name }) => name)).toContainEqual(
        expect.stringMatching(/^Pioneer One.*, season 1, 3 episodes$/),
      );
    });

    test('calls what nobody played for a long time unplayed, unless another plugin does', async () => {
      const at = (days: number) => new Date(Date.now() - days * DAY).toISOString();
      const item = (name: string, size: number) => ({
        ...{ Id: name, Name: name, Type: 'Movie', DateCreated: at(900), Path: `/media/movies/${name}.mkv` },
        MediaSources: [{ Path: `/media/movies/${name}.mkv`, Size: size }],
      });
      const all = [item('Old', 5e9), item('Never', 3e9), item('Fresh', 4e9)];
      const played = [
        { ...all[2], UserData: { LastPlayedDate: at(2) } },
        { ...all[0], UserData: { LastPlayedDate: at(500) } },
      ];
      const answers = {
        'GET /Users': [{ Id: 'u' }],
        'GET /Library/VirtualFolders': [
          { Name: 'Movies', ItemId: 'l', CollectionType: 'movies', Locations: ['/media/movies'] },
        ],
        'GET /Items': ({ query }: Row) => ({ Items: query.userId ? played : all }),
      };
      await using plugin = await open(answers);
      const { folder, unused } = await plugin.collect('library');
      expect(folder).toMatchObject([{ size: 12e9, items: 3 }]);
      expect(unused).toMatchObject([
        { id: 'unplayed-movies', name: 'Unplayed movies', size: 8e9, items: 2, reason: 'Not played in 12 months' },
      ]);
      const from = [{ plugin: 'movies', connection: 'x', id: 'x' }];
      const largest = [{ name: 'Old', size: 1, unused: 'x' }];
      const seen = { folder: [{ kind: 'folder', id: 'x', name: 'X', type: 'movies', size: 1, from, largest }] };
      await using other = await open(answers, { seen });
      expect((await other.collect('library')).unused).toEqual([]);
    });

    test('scans all libraries', async () => {
      await using plugin = await open({
        'GET /ScheduledTasks': [{ Id: 'scan', Key: 'RefreshLibrary', Name: 'Scan', State: 'Idle' }],
        'GET /ScheduledTasks/scan': { State: 'Idle', LastExecutionResult: { Status: 'Completed' } },
        'POST /ScheduledTasks/Running/scan': '',
      });
      const { folder } = await plugin.collect('library');
      await plugin.act('scan', `folder:${folder![0]!.id}`);
      expect(plugin.changes).toMatchObject([{ path: '/ScheduledTasks/Running/scan' }]);
    });

    test('says what is wrong with the connection', async () => {
      await using plugin = await open({ 'GET /System/Info': reply(401) });
      await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
      const info = (await fixture(new URL(`../../${id}/test/fixtures/${id}.json`, import.meta.url)))[
        'GET /System/Info/Public'
      ] as Row;
      plugin.answer('GET /System/Info/Public', { ...info, Version: old });
      await expect(plugin.test()).rejects.toThrow(/^This version is too old/);
      plugin.answer('GET /System/Info/Public', '<html></html>');
      await expect(plugin.test()).rejects.toThrow(/at this address/);
      plugin.break('timeout');
      await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
    });

    test('works without anything in it', async () => {
      await using plugin = await open({
        ...{ [SESSIONS]: [], 'GET /ScheduledTasks': [], 'GET /Users': [], 'GET /Items': { Items: [] } },
        ...{ 'GET /Library/VirtualFolders': [], 'GET /Items/Counts': {} },
      });
      expect(await plugin.collect()).toMatchObject({ stream: [], job: [], folder: [], unused: [], event: [] });
    });
  });
}
