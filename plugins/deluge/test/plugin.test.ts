import { reply, type Sent } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { bodyOf, openClient, type Row, recorded } from '../../_downloads/test/suite.ts';

const answers = await recorded('deluge');
const fields = { address: 'http://192.0.2.10:8112', password: 'test' };
const ok = (result: unknown) => ({ result, error: null, id: 1 });
const open = (more: Record<string, unknown> = {}, options = {}) =>
  openClient(
    'deluge',
    {
      'POST /json': (sent: Sent) => {
        const { method } = bodyOf(sent);
        const found = more[method] ?? answers[method] ?? ok(method === 'auth.login');
        return typeof found === 'function' ? found() : found;
      },
    },
    fields,
    options,
  );
const view = (torrents: Row) =>
  ok({ connected: true, torrents, filters: { state: [['All', 1]] }, stats: { free_space: 5e9 } });
const row = { name: 'A', progress: 20, total_wanted: 1000, time_added: 1_798_000_000, num_seeds: 0 };

test('shows recorded torrents and free space', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Deluge', version: '2.2.0' });
  const { download, stat, folder } = await plugin.collect();
  expect(download!.length).toBeGreaterThan(0);
  expect(stat!.map(({ id }) => id)).toEqual(['torrents', 'free', 'limit']);
  expect(folder).toMatchObject([{ path: '/downloads' }]);
});

test.each([
  ['Downloading', { state: 'running' }],
  ['Paused', { state: 'stopped' }],
  ['Queued', { state: 'scheduled' }],
  ['Error', { state: 'failed', problem: 'No space left' }],
])('reads the state %s', async (state, expected) => {
  await using plugin = await open({ 'web.update_ui': view({ a: { ...row, state, message: 'No space left' } }) });
  expect((await plugin.collect('queue')).download).toMatchObject([{ id: 'a', progress: 20, ...expected }]);
});

test('signs in again when the page forgot the sign-in', async () => {
  let signedIn = false;
  await using plugin = await open({
    'auth.login': () => {
      signedIn = true;
      return ok(true);
    },
    'web.update_ui': () =>
      signedIn
        ? view({ a: { ...row, state: 'Downloading' } })
        : { result: null, error: { message: 'Not authenticated', code: 1 } },
  });
  expect((await plugin.collect('queue')).download).toHaveLength(1);
});

test('connects the page with the daemon', async () => {
  await using plugin = await open({ 'web.connected': ok(false), 'web.connect': ok([]) });
  await plugin.test();
  expect(plugin.sent.map(bodyOf).find(({ method }) => method === 'web.connect')?.params).toHaveLength(1);
  await using none = await open({ 'web.connected': ok(false), 'web.get_hosts': ok([]) });
  await expect(none.test()).rejects.toThrow('knows no daemon');
});

test('pauses, removes and puts the old limit back', async () => {
  const limit = { download_location: '/downloads', max_download_speed: 900 };
  await using plugin = await open({
    'web.update_ui': view({ a: { ...row, state: 'Downloading' } }),
    'core.get_config_values': ok(limit),
  });
  await plugin.collect('queue');
  await plugin.act('pause', 'a');
  await plugin.act('remove', 'a', { files: false });
  await plugin.act('slow');
  await plugin.act('fast');
  const sent = plugin.sent.map(bodyOf).map(({ method, params }) => [method, params]);
  expect(sent).toContainEqual(['core.pause_torrents', [['a']]]);
  expect(sent).toContainEqual(['core.remove_torrent', ['a', false]]);
  expect(sent.filter(([method]) => method === 'core.set_config').map(([, [config]]) => config)).toEqual([
    { max_download_speed: 1_250_000 / 1024 },
    { max_download_speed: 900 },
  ]);
});

test('works without torrents, and says what is wrong', async () => {
  await using plugin = await open({ 'web.update_ui': view({}) });
  expect((await plugin.collect('queue')).download).toEqual([]);
  await using wrong = await open({ 'auth.login': ok(false) });
  await expect(wrong.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break(reply(200, '<html>'));
  await expect(plugin.test()).rejects.toThrow('There is no Deluge at this address');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
