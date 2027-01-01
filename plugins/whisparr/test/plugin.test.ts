import { expect, test } from 'vitest';
import { openArr } from '../../_arr/test/suite.ts';

const service = { plugin: 'whisparr', api: '/api/v3' } as const;

test('works with a new installation', async () => {
  await using plugin = await openArr(service);
  expect(await plugin.test()).toEqual({ name: 'Whisparr', version: '2.0.0.2130' });
  expect(await plugin.collect()).toMatchObject({ download: [], missing: [], release: [], folder: [], event: [] });
});

test('shows sites and scenes', async () => {
  const series = { id: 1, title: 'Site', titleSlug: 'site', path: '/videos/Site' };
  const scene = { id: 5, seriesId: 1, title: 'Scene', releaseDate: '2026-12-01' };
  await using plugin = await openArr(service, {
    answers: {
      'GET /api/v3/series': [{ ...series, statistics: { episodeFileCount: 3, sizeOnDisk: 5e9 } }],
      'GET /api/v3/wanted/missing': { totalRecords: 1, records: [{ ...scene, series }] },
    },
  });
  const { missing } = await plugin.collect('wanted');
  const { folder, stat } = await plugin.collect('library');
  expect(missing).toMatchObject([{ name: 'Scene', note: 'Site', type: 'other' }]);
  expect(folder).toMatchObject([{ type: 'videos', size: 5e9 }]);
  expect(stat!.find(({ id }) => id === 'scenes')).toMatchObject({ value: 3 });
});

test('refuses version 3, which has another API', async () => {
  await using plugin = await openArr(service, {
    answers: { 'GET /api/v3/system/status': { appName: 'Whisparr', version: '3.0.0.900' } },
  });
  await expect(plugin.test()).rejects.toThrow('This plugin works with version 2');
});
