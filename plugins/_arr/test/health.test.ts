import { expect, test } from 'vitest';
import { collectHealth } from '../health.ts';

const rows = [
  {
    source: 'RemotePathMappingCheck',
    type: 'error',
    message:
      'Remote download client qBittorrent places downloads in /data/torrents/tv but this directory does not appear to exist. Likely missing or incorrect remote path mapping.',
  },
  { source: 'DownloadClientSortingCheck', type: 'warning', message: 'Download client qBittorrent has sorting on.' },
  { source: 'SomethingNewCheck', type: 'warning', message: 'A short note' },
  {
    source: 'SomethingLongCheck',
    type: 'warning',
    message: 'This check was added in a later version and explains at length what a person could do about it',
  },
  { source: 'UpdateCheck', type: 'warning', message: 'New update is available' },
];
const lab = {
  get: async () => rows,
  hash: async (_kind: string, text: string) => `${text.length}`.padEnd(8, '0'),
  keep: { get: async () => undefined, set: async () => {} },
};

test('titles are short, the whole message is kept', async () => {
  const list = await collectHealth(lab as never, '/api/v3', 'Sonarr', (path) => path);
  expect(list.map(({ name }) => name)).toEqual([
    'Sonarr: Download folder not found',
    'Sonarr: Sorting is on in the download client',
    'Sonarr: A short note',
    'Sonarr: This check was added in a later version and…',
  ]);
  expect(list[0]!.why).toContain('/data/torrents/tv');
});
