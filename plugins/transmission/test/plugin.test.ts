import { reply, type Sent } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { bodyOf, openClient, type Row, recorded } from '../../_downloads/test/suite.ts';

const answers = await recorded('transmission');
const fields = { address: 'http://192.0.2.10:9091', user: 'alex', password: 'test' };
const FILM = '53aeb9a30825c717598c9f7ad62740b7f462b880';
const open = (more: Record<string, unknown> = {}) =>
  openClient(
    'transmission',
    {
      'POST /transmission/rpc': (sent: Sent) => {
        const { method } = bodyOf(sent);
        return more[method] ?? answers[method] ?? { result: 'success', arguments: {} };
      },
    },
    fields,
  );
const torrents = (...rows: Row[]) => ({ 'torrent-get': { result: 'success', arguments: { torrents: rows } } });

test('shows a running download, free space and the limit', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Transmission', version: '4.1.5' });
  const { download, folder, volume, stat } = await plugin.collect();
  expect(download!.find(({ id }) => id === FILM)).toMatchObject({
    name: 'Open.Film.2026.1080p.WEB-DL.x264-LAB',
    state: 'running',
    type: 'movie',
    speed: 1_507_328,
    timeLeft: 119_000,
  });
  expect(volume).toMatchObject([{ id: 'downloads', state: 'healthy' }]);
  expect(folder).toMatchObject([{ volume: 'downloads', path: '/downloads/complete' }]);
  expect(stat!.find(({ id }) => id === 'limit')).toMatchObject({ value: 1.5, unit: 'MB/s' });
});

test('takes the session id from the first answer', async () => {
  let id = 'first';
  await using plugin = await openClient(
    'transmission',
    {
      'POST /transmission/rpc': ({ headers }: Sent) =>
        headers?.['X-Transmission-Session-Id'] === id
          ? answers['session-get']
          : reply(409, '', { 'X-Transmission-Session-Id': id }),
    },
    fields,
  );
  expect(await plugin.test()).toMatchObject({ version: '4.1.5' });
  id = 'second';
  expect(await plugin.test()).toMatchObject({ version: '4.1.5' });
  expect(plugin.sent).toHaveLength(4);
});

test('asks only for what changed after the first time', async () => {
  const one = { id: 1, hashString: 'a', name: 'A', status: 4, percentDone: 0.5, addedDate: 1_798_000_000 };
  const other = { ...one, id: 2, hashString: 'b', name: 'B' };
  const found: Record<string, unknown> = torrents(one, other);
  await using plugin = await open(found);
  await plugin.collect('queue');
  found['torrent-get'] = { result: 'success', arguments: { torrents: [{ ...one, percentDone: 0.75 }], removed: [2] } };
  expect((await plugin.collect('queue')).download).toMatchObject([{ id: 'a', progress: 75 }]);
  expect(bodyOf(plugin.sent.at(-1)!).arguments.ids).toBe('recently-active');
});

test.each([
  [{ status: 0, percentDone: 0.1 }, { state: 'stopped' }],
  [{ status: 3, percentDone: 0.1 }, { state: 'scheduled' }],
  [{ status: 2, percentDone: 1 }, { state: 'running' }],
  [
    { status: 4, percentDone: 0.1, error: 3, errorString: 'No data found' },
    { state: 'failed', problem: 'No data found' },
  ],
  [
    { status: 4, percentDone: 0.1, error: 2, errorString: 'Tracker gone' },
    { state: 'running', problem: 'No seeders' },
  ],
])('reads the state of %o', async (more, expected) => {
  const row = { id: 1, hashString: 'a', name: 'A', addedDate: 1_798_000_000, peersSendingToUs: 0, ...more };
  await using plugin = await open(torrents(row));
  expect((await plugin.collect('queue')).download).toMatchObject([expected]);
});

test('pauses, removes, slows down and sets limits', async () => {
  await using plugin = await open();
  await plugin.collect('queue');
  const from = plugin.sent.length;
  await plugin.act('pause', FILM);
  await plugin.act('resumeAll');
  await plugin.act('remove', FILM, { files: true });
  await plugin.act('slow');
  await plugin.act('limit', undefined, { download: 2_000_000 });
  expect(plugin.sent.slice(from).map(bodyOf)).toEqual([
    { method: 'torrent-stop', arguments: { ids: [FILM] } },
    { method: 'torrent-start', arguments: {} },
    { method: 'torrent-remove', arguments: { ids: [FILM], 'delete-local-data': true } },
    { method: 'session-set', arguments: { 'alt-speed-enabled': true } },
    {
      method: 'session-set',
      arguments: { 'speed-limit-down-enabled': true, 'speed-limit-down': 2000, 'speed-limit-up-enabled': false },
    },
  ]);
});

test('works without torrents, and says what is wrong', async () => {
  await using plugin = await open({ ...torrents(), 'free-space': { result: 'No such file or directory' } });
  expect(await plugin.collect()).toMatchObject({ download: [], volume: [] });
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break(reply(403));
  await expect(plugin.test()).rejects.toThrow('rpc-whitelist');
  plugin.break(reply(200, '<html>'));
  await expect(plugin.test()).rejects.toThrow('There is no Transmission at this address');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
