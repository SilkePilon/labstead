import { expect, test } from 'vitest';
import { openArr, testArr } from '../../_arr/test/suite.ts';

const service = { plugin: 'lidarr', api: '/api/v1' } as const;

testArr({
  ...service,
  version: '3.1.6.5079',
  list: '/artist',
  folder: 'music',
  stuck: {
    id: '0a7e4775cfc11dc742bfe988d3e510e1c1bd6993',
    name: 'Guess Who’s a Mess',
    search: 'AlbumSearch',
    ids: 'albumIds',
  },
  skip: { path: '/album/monitor', ids: 'albumIds' },
  played: 'Brad Sucks',
});

test('does not import files without known tracks', async () => {
  const row = {
    id: 1,
    title: 'Music',
    downloadId: 'A1',
    size: 10,
    sizeleft: 0,
    status: 'completed',
    trackedDownloadState: 'importFailed',
    trackedDownloadStatus: 'warning',
    statusMessages: [{ title: 'x', messages: ["Couldn't find similar album for [/downloads/x]"] }],
  };
  await using plugin = await openArr(service, {
    answers: {
      'GET /api/v1/queue': { records: [row] },
      'GET /api/v1/manualimport': [{ path: '/downloads/x/1.flac', tracks: [] }],
    },
  });
  expect((await plugin.collect('queue')).download).toMatchObject([{ problem: "Couldn't find similar album" }]);
  await expect(plugin.act('accept', 'download:a1')).rejects.toThrow(/cannot tell what the files are/);
  plugin.answer('GET /api/v1/manualimport', []);
  await expect(plugin.act('accept', 'download:a1')).rejects.toThrow(/found no files/);
  expect(plugin.changes).toEqual([]);
});
