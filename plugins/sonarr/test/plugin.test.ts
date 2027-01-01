import { expect, test } from 'vitest';
import { openArr, testArr } from '../../_arr/test/suite.ts';

const service = { plugin: 'sonarr', api: '/api/v3' } as const;

testArr({
  ...service,
  version: '4.0.20.3014',
  list: '/series',
  folder: 'series',
  stuck: {
    id: '6b59132368b8e68eae2a248d5f1cb940216a70f4',
    name: 'Pioneer One',
    search: 'EpisodeSearch',
    ids: 'episodeIds',
  },
  skip: { path: '/episode/monitor', ids: 'episodeIds' },
  played: 'Pioneer One',
});

const series = { id: 1, title: 'Pioneer One', titleSlug: 'pioneer-one' };
const episode = (id: number, more = {}) => ({
  id,
  seriesId: 1,
  seasonNumber: 1,
  episodeNumber: id,
  title: 'A',
  ...more,
});
const row = (id: number, more = {}) => ({
  id: 900 + id,
  seriesId: 1,
  episodeId: id,
  series,
  episode: episode(id),
  title: 'Pioneer.One.S01.1080p',
  size: 4e9,
  sizeleft: 1e9,
  timeleft: '00:10:00',
  status: 'downloading',
  trackedDownloadState: 'downloading',
  trackedDownloadStatus: 'ok',
  downloadId: 'PACK',
  ...more,
});

test('shows a season as one download', async () => {
  await using plugin = await openArr(service, {
    answers: {
      'GET /api/v3/queue': { records: [row(1), row(2), row(3), { id: 7, title: 'Unknown', status: 'queued' }] },
    },
  });
  const { download } = await plugin.collect('queue');
  expect(download).toMatchObject([
    {
      id: 'pack',
      name: 'Pioneer One',
      note: 'Season 1, 3 episodes',
      progress: 75,
      timeLeft: 600_000,
      state: 'running',
    },
    { id: 'queue-7', name: 'Unknown', state: 'scheduled', cannot: ['accept', 'replace'] },
  ]);
  expect(download![0]!.speed).toBeCloseTo(1e9 / 600);
});

test('imports a download with an uncertain match', async () => {
  const blocked = row(2, {
    trackedDownloadState: 'importBlocked',
    trackedDownloadStatus: 'warning',
    sizeleft: 0,
    statusMessages: [{ title: 'x', messages: ['Title mismatch. Check the wiki.'] }],
  });
  await using plugin = await openArr(service, {
    answers: {
      'GET /api/v3/queue': { records: [blocked] },
      'GET /api/v3/manualimport': [{ path: '/downloads/a.mkv', quality: { quality: { id: 3 } }, episodes: [] }],
      'GET /api/v3/command/1': { status: 'completed' },
    },
  });
  const { download } = await plugin.collect('queue');
  expect(download).toMatchObject([{ state: 'failed', problem: 'Title mismatch', progress: 100, cannot: [] }]);
  await plugin.act('accept', 'download:pack');
  expect(plugin.changes).toMatchObject([
    {
      path: '/api/v3/command',
      body: {
        name: 'ManualImport',
        files: [{ path: '/downloads/a.mkv', seriesId: 1, episodeIds: [2], downloadId: 'PACK' }],
      },
    },
  ]);
  plugin.answer('GET /api/v3/command/1', {
    status: 'failed',
    exception: 'NzbDrone.Core.SomeException: Disk is full\n at',
  });
  await expect(plugin.act('accept', 'download:pack')).rejects.toThrow(/^Disk is full$/);
});

test('shows upcoming episodes with their time', async () => {
  const airs = new Date(Date.now() + 3 * 86_400_000).toISOString();
  await using plugin = await openArr(service, {
    answers: { 'GET /api/v3/calendar': [episode(8, { series, airDateUtc: airs, monitored: true, hasFile: false })] },
  });
  const { release } = await plugin.collect('calendar');
  expect(release).toMatchObject([
    { name: 'Pioneer One', note: 'Season 1, episode 8', releasedAt: Date.parse(airs), allDay: false, wanted: true },
  ]);
});

test('says which quality is below the wanted one', async () => {
  const low = episode(4, { series, episodeFile: { quality: { quality: { name: 'SDTV', resolution: 480 } } } });
  await using plugin = await openArr(service, {
    answers: { 'GET /api/v3/wanted/cutoff': { totalRecords: 1, records: [{ ...low, id: 400 }] } },
  });
  const { missing } = await plugin.collect('wanted');
  expect(missing!.at(-1)).toMatchObject({ id: '400', reason: 'Only 480p in the library' });
});

test('gives a health warning a short name and leaves out updates', async () => {
  const warning = { type: 'error', message: 'No root folder. Check the mount.', source: 'RootFolderCheck' };
  await using plugin = await openArr(service, {
    answers: {
      'GET /api/v3/health': [warning, { source: 'UpdateCheck', type: 'warning', message: 'New update is available' }],
    },
  });
  const [first] = (await plugin.collect('health')).issue!;
  expect(first).toMatchObject({
    name: 'Sonarr: Library folder missing',
    why: 'No root folder. Check the mount',
    level: 'bad',
  });
  const [second] = (await plugin.collect('health')).issue!;
  expect(second!.since).toBe(first!.since);
});

test('shows a finished season as one event', async () => {
  const date = '2026-12-31T10:00:00Z';
  const done = [1, 2].map((id) => ({
    id,
    date,
    eventType: 'downloadFolderImported',
    downloadId: 'PACK',
    series,
    episode: episode(id),
  }));
  await using plugin = await openArr(service, { answers: { 'GET /api/v3/history': { records: done } } });
  expect((await plugin.collect('history')).event).toMatchObject([
    { name: 'Pioneer One, season 1, 2 episodes', at: Date.parse(date), reason: 'Added to the library' },
  ]);
});
