import { fixture, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { openClient, type Row } from '../../_downloads/test/suite.ts';

const answers = await fixture(new URL('fixtures/pyload.json', import.meta.url));
const fields = { address: 'http://192.0.2.10:8000', key: 'test' };
const open = (more = {}) => openClient('pyload', { ...answers, ...more }, fields);
const link = (status: number, error = '') => ({ fid: status, status, statusmsg: 'x', error });
const queue = (pack: Row, active: Row[] = [], pause = false) => ({
  'GET /api/get_queue_data': [
    { pid: 1, name: 'A', sizetotal: 1000, sizedone: 200, linkstotal: 2, linksdone: 1, ...pack },
  ],
  'GET /api/status_downloads': active,
  'GET /api/status_server': { pause },
});

test('shows recorded packages, free space and the limit', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'pyLoad', version: '0.5.0' });
  const { download, folder, stat } = await plugin.collect();
  expect(download!.find(({ name }) => name === 'Gone')).toMatchObject({ state: 'failed', problem: 'File not found' });
  expect(folder).toMatchObject([{ path: '/downloads' }]);
  expect(stat!.map(({ id }) => id)).toEqual(['free', 'limit']);
});

test.each([
  [queue({ links: [link(0), link(3)] }), { state: 'scheduled', note: '1 of 2 files', progress: 20 }],
  [queue({ links: [link(0), link(3)] }, [], true), { state: 'stopped' }],
  [queue({ links: [link(0), link(8, 'No free slot')] }), { state: 'failed', problem: 'No free slot' }],
  [
    queue({ links: [link(0), link(12)] }, [{ package_id: 1, speed: 100, size: 800, bleft: 500 }]),
    { state: 'running', progress: 50, speed: 100, timeLeft: 5000 },
  ],
])('reads the state of a package', async (more, expected) => {
  await using plugin = await open(more);
  expect((await plugin.collect('queue')).download).toMatchObject([expected]);
});

test('pauses everything, retries and removes a package', async () => {
  const more = queue({ links: [link(8)] });
  const posts = ['pause_server', 'unpause_server', 'restart_package', 'delete_packages'];
  await using plugin = await open({ ...more, ...Object.fromEntries(posts.map((path) => [`POST /api/${path}`, ''])) });
  expect((await plugin.collect('queue')).download![0]!.cannot).toEqual(['pause', 'resume']);
  await plugin.act('pauseAll');
  await plugin.act('resumeAll');
  await plugin.act('retry', '1');
  await plugin.act('remove', '1', { files: false });
  expect(plugin.changes).toMatchObject([
    { path: '/api/pause_server' },
    { path: '/api/unpause_server' },
    { path: '/api/restart_package', query: { package_id: '1' } },
    { path: '/api/delete_packages', body: { package_ids: [1] } },
  ]);
});

test('switches the limit off again', async () => {
  const value = (option: string) => `GET /api/get_config_value?category=download&option=${option}&section=core`;
  await using plugin = await open({
    [value('limit_speed')]: false,
    [value('max_speed')]: -1,
    'POST /api/set_config_value': '',
  });
  await plugin.act('slow');
  await plugin.act('fast');
  expect(plugin.changes.map(({ body }) => body)).toMatchObject([
    { option: 'max_speed', value: '1221' },
    { option: 'limit_speed', value: 'True' },
    { option: 'limit_speed', value: 'False' },
  ]);
});

test('works without packages, and says what is wrong', async () => {
  await using plugin = await open({ 'GET /api/get_queue_data': [] });
  expect((await plugin.collect('queue')).download).toEqual([]);
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break(reply(404));
  await expect(plugin.test()).rejects.toThrow('There is no pyLoad with API keys here');
  plugin.break(reply(200, '<html>1.0</html>'));
  await expect(plugin.test()).rejects.toThrow('There is no pyLoad at this address');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
