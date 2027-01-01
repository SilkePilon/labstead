import { reply, type Sent } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { bodyOf, handledBy, openClient, type Row, recorded } from '../../_downloads/test/suite.ts';

const answers = await recorded('nzbget');
const fields = { address: 'http://192.0.2.10:6789', password: 'test' };
const ok = (result: unknown) => ({ version: '1.1', result });
const open = (more: Record<string, unknown> = {}, options = {}) =>
  openClient(
    'nzbget',
    { 'POST /jsonrpc': (sent: Sent) => more[bodyOf(sent).method] ?? answers[bodyOf(sent).method] ?? ok(true) },
    fields,
    options,
  );
const group = (more: Row) => ({
  NZBID: 7,
  NZBName: 'A',
  Category: 'tv',
  FileSizeMB: 100,
  RemainingSizeMB: 25,
  ...more,
});
const past = (more: Row) => ({
  NZBID: 9,
  Name: 'B',
  HistoryTime: Math.round(Date.now() / 1000) - 60,
  FileSizeMB: 5,
  ...more,
});

test('shows a recorded download and the disk', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'NZBGet', version: '26.3' });
  const { download, folder, volume } = await plugin.collect();
  expect(download!.find(({ name }) => name === 'Small.Film.2025.1080p')).toMatchObject({
    type: 'movie',
    note: 'Movies',
  });
  expect(volume).toMatchObject([{ state: 'healthy' }]);
  expect(folder).toMatchObject([{ path: '/downloads/completed', volume: 'downloads' }]);
});

test.each([
  ['DOWNLOADING', false, { state: 'running', speed: 1000, progress: 75 }],
  ['QUEUED', false, { state: 'scheduled' }],
  ['PAUSED', false, { state: 'stopped' }],
  ['DOWNLOADING', true, { state: 'stopped' }],
  ['UNPACKING', true, { state: 'running' }],
])('reads the state %s', async (Status, DownloadPaused, expected) => {
  await using plugin = await open({
    listgroups: ok([group({ Status })]),
    status: ok({ DownloadRate: 1000, DownloadPaused }),
    history: ok([]),
  });
  expect((await plugin.collect('queue')).download).toMatchObject([{ id: '7', type: 'series', ...expected }]);
});

test.each([
  ['FAILURE/HEALTH', 'Parts are missing on the server'],
  ['FAILURE/UNPACK', 'Unpacking failed'],
  ['WARNING/PASSWORD', 'Password required'],
])('says why a download failed: %s', async (Status, problem) => {
  await using plugin = await open({ listgroups: ok([]), history: ok([past({ Status })]) });
  expect((await plugin.collect('queue')).download).toMatchObject([{ id: '9', state: 'failed', problem }]);
});

test('uses the id of the library manager, so nothing is listed twice', async () => {
  const mine = group({ Status: 'QUEUED', Parameters: [{ Name: 'drone', Value: 'abc123' }] });
  const more = { listgroups: ok([mine]), history: ok([past({ Status: 'DELETED/MANUAL' })]) };
  await using plugin = await open(more);
  expect((await plugin.collect('queue')).download).toMatchObject([{ id: 'abc123' }]);
  await plugin.act('pause', 'abc123');
  expect(bodyOf(plugin.sent.at(-1)!)).toEqual({ method: 'editqueue', params: ['GroupPause', '', [7]] });
  await using helped = await open(more, { seen: handledBy('ABC123', 'Not imported') });
  expect((await helped.collect('queue')).download).toEqual([]);
});

test('retries and removes', async () => {
  await using plugin = await open({
    listgroups: ok([group({ Status: 'QUEUED' })]),
    history: ok([past({ Status: 'FAILURE/PAR' })]),
  });
  await plugin.collect('queue');
  await plugin.act('retry', '9');
  await plugin.act('remove', '7', { files: false });
  await plugin.act('remove', '9', { files: true });
  const sent = plugin.sent.map(bodyOf).filter(({ method }) => method === 'editqueue');
  expect(sent.map(({ params }) => params)).toEqual([
    ['HistoryRedownload', '', [9]],
    ['GroupFinalDelete', '', [7]],
    ['HistoryFinalDelete', '', [9]],
  ]);
});

test('puts the old limit back', async () => {
  await using plugin = await open({ status: ok({ DownloadLimit: 2_048_000 }) });
  await plugin.act('slow');
  await plugin.act('fast');
  const speeds = plugin.sent.map(bodyOf).filter(({ method }) => method === 'rate');
  expect(speeds.map(({ params }) => params)).toEqual([[1221], [2000]]);
});

test('works without downloads, and says what is wrong', async () => {
  await using plugin = await open({ listgroups: ok([]), history: ok([]) });
  expect((await plugin.collect('queue')).download).toEqual([]);
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break(reply(200, '<html>'));
  await expect(plugin.test()).rejects.toThrow('There is no NZBGet at this address');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
