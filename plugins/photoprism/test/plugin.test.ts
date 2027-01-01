import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const PHOTOS = 'GET /api/v1/photos?count=1&offset=1000000000';
const METRICS = 'GET /api/v1/metrics';
const answers = await fixture(new URL('fixtures/v2612.json', import.meta.url));
const open = (more = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:2342', token: 'test' },
  });
const line = (stat: string, value: number) => `photoprism_statistics_media_count{stat="${stat}"} ${value}`;

test('shows recorded counts', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '261223', cannot: [] });
  const { stat, job } = await plugin.collect();
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['photos', 12],
    ['videos', 0],
    ['albums', 0],
    ['people', 0],
    ['review', 12],
  ]);
  expect(job).toMatchObject([{ id: 'index', state: 'scheduled', cannot: ['stop'] }]);
});

test('counts live photos and storage', async () => {
  const used = 'photoprism_usage_files_bytes{state="used"} 2.5e+11';
  await using plugin = await open({
    [METRICS]: [line('photos', 1000), line('live', 20), line('animated', 3), line('videos', 50), used].join('\n'),
  });
  const { stat } = await plugin.collect('counts');
  expect(stat!.map(({ id, value }) => [id, value])).toEqual(
    expect.arrayContaining([
      ['photos', 1023],
      ['videos', 50],
      ['storage', 250],
    ]),
  );
});

test('runs and stops the index', async () => {
  await using plugin = await open({ 'DELETE /api/v1/index': { code: 200 } });
  await plugin.collect('jobs');
  await plugin.act('run', 'index');
  await plugin.act('stop', 'index');
  expect(plugin.changes.map(({ method, path, body }) => [method, path, body])).toEqual([
    ['POST', '/api/v1/index', { path: '/', rescan: false, cleanup: false }],
    ['DELETE', '/api/v1/index', undefined],
  ]);
  const { job } = await plugin.collect('jobs');
  expect(job).toMatchObject([{ state: 'succeeded', lastAt: expect.any(Number), cannot: ['stop'] }]);
});

test('remembers that the index failed', async () => {
  await using plugin = await open({ 'POST /api/v1/index': reply(507, '{"error":"Insufficient storage"}') });
  await plugin.collect('jobs');
  await expect(plugin.act('run', 'index')).rejects.toThrow();
  expect((await plugin.collect('jobs')).job).toMatchObject([{ state: 'failed', problem: expect.any(String) }]);
});

test('says what is wrong', async () => {
  await using plugin = await open({ [PHOTOS]: reply(403) });
  expect(await plugin.test()).toEqual({ version: '261223', cannot: ['run', 'stop'] });
  plugin.answer(METRICS, '<html>');
  await expect(plugin.test()).rejects.toThrow('There is no PhotoPrism at this address');
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
