import { reply, type Sent } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { bodyOf, openClient, type Row, recorded } from '../../_downloads/test/suite.ts';

const { diskspace, ...modes } = await recorded('rutorrent');
const fields = { address: 'http://192.0.2.10:8080' };
const RPC = 'POST /plugins/httprpc/action.php';
const open = (more: Record<string, unknown> = {}, other: Row = {}) =>
  openClient(
    'rutorrent',
    {
      [RPC]: (sent: Sent) => {
        const { mode } = bodyOf(sent);
        return more[mode] ?? modes[mode] ?? ['0'];
      },
      'GET /plugins/diskspace/action.php': diskspace,
      'GET /js/webui.js': 'var theWebUI = { version: "5.3.30",',
      'GET /php/getplugins.php': 'theWebUI.deltaTime = 0;',
      ...other,
    },
    fields,
  );
const torrent = (more: Record<number, string>) => {
  const row = Array(36).fill('0') as string[];
  Object.assign(row, { 0: '1', 3: '1', 4: 'A', 5: '1000', 14: 'tv%20shows', 19: '750', 29: '' }, more);
  return { list: { t: { AB: row }, cid: 1 } };
};

test('shows a recorded download, free space and the folder', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'ruTorrent', version: '5.3.30' });
  const { download, folder, volume, stat } = await plugin.collect();
  const film = download!.find(({ name }) => name.startsWith('Open.Film'))!;
  expect(film).toMatchObject({ id: '53aeb9a30825c717598c9f7ad62740b7f462b880', type: 'movie', note: 'movies' });
  expect(film.progress).toBeCloseTo(8.3, 1);
  expect(volume).toHaveLength(1);
  expect(folder![0]!.path).toMatch(/^\//);
  expect(stat!.map(({ id }) => id)).toContain('free');
});

test.each([
  [{ 12: '250' }, { state: 'running', progress: 25, speed: 250, timeLeft: 3000, type: 'series', note: 'tv shows' }],
  [{ 3: '0' }, { state: 'stopped' }],
  [{ 0: '0' }, { state: 'stopped' }],
  [{ 1: '1', 3: '0' }, { state: 'running' }],
  [{ 29: 'Tracker: [Timed out]' }, { state: 'running' }],
  [{ 29: '[No space left on device]' }, { state: 'failed', problem: 'No space left on device' }],
])('reads the state of %o', async (more, expected) => {
  await using plugin = await open(torrent(more));
  expect((await plugin.collect('queue')).download).toMatchObject([{ id: 'ab', ...expected }]);
});

test('opens the page once when ruTorrent did not start yet', async () => {
  let started = false;
  await using plugin = await open(
    {},
    {
      [RPC]: () => (started ? modes.list : reply(500, 'Warning: XMLRPC call is failed.')),
      'GET /php/getplugins.php': () => {
        started = true;
        return 'theWebUI.deltaTime = 0;';
      },
    },
  );
  expect((await plugin.collect('queue')).download!.length).toBeGreaterThan(0);
  await using never = await open({}, { [RPC]: reply(500, 'Warning: XMLRPC call is failed.') });
  await expect(never.test()).rejects.toThrow('ruTorrent cannot reach rTorrent');
});

test('pauses, resumes and removes with the files', async () => {
  await using plugin = await open(torrent({}));
  await plugin.collect('queue');
  const from = plugin.changes.length;
  await plugin.act('pause', 'ab');
  await plugin.act('resume', 'ab');
  await plugin.act('remove', 'ab', { files: true });
  await plugin.act('remove', 'ab', { files: false });
  expect(plugin.changes.slice(from).map(bodyOf)).toEqual([
    { mode: 'pause', hash: 'AB' },
    { mode: 'start', hash: 'AB' },
    { mode: 'removewithdata', hash: 'AB', v: '1' },
    { mode: 'remove', hash: 'AB' },
  ]);
});

test('marks the files itself in an older version', async () => {
  await using plugin = await open({ ...torrent({}), removewithdata: reply(500, 'Warning: XMLRPC call is failed.') });
  await plugin.collect('queue');
  await plugin.act('remove', 'ab', { files: true });
  const sent = plugin.changes.slice(-3).map(({ body }) => String(body));
  expect(sent[1]).toContain('<methodName>d.custom5.set</methodName>');
  expect(sent[2]).toBe('mode=remove&hash=AB');
});

test('puts the old limit back', async () => {
  await using plugin = await open({ ttl: ['0', '0', '0', '5000000'] });
  await plugin.act('slow');
  await plugin.act('fast');
  const speeds = plugin.changes.map(bodyOf).filter(({ mode }) => mode === 'setdl');
  expect(speeds.map(({ s }) => s)).toEqual(['1250000', '5000000']);
});

test('works without torrents, and says what is wrong', async () => {
  await using plugin = await open({ list: { t: [], cid: 1 } });
  expect((await plugin.collect('queue')).download).toEqual([]);
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break(reply(404));
  await expect(plugin.test()).rejects.toThrow('its plugin httprpc is off');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
