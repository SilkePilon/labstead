import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const COLLECTIONS = 'GET /api/v1/collections';
const WORKER = 'GET /api/v1/worker';
const answers = await fixture(new URL('fixtures/v2.json', import.meta.url));
const open = (more = {}, keep = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:3000', token: 'test' },
    keep,
  });
const queue = (pending: number, done: number, failed = 0) => ({ data: { link: { pending, done, failed } } });

test('shows recorded counts and the queue', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '2.18.0' });
  const { stat, job } = await plugin.collect();
  expect(stat).toMatchObject([
    { id: 'links', value: 3 },
    { id: 'collections', value: 1 },
  ]);
  expect(job).toMatchObject([{ state: 'scheduled', waiting: 0, failures: 3 }]);
});

test('tells when the queue hangs', async () => {
  const at = Date.now() - 2 * 3_600_000;
  await using plugin = await open({ [WORKER]: queue(4, 10, 1) }, { moved: { handled: 11, at } });
  expect((await plugin.collect('queue')).job).toMatchObject([{ state: 'failed', waiting: 4 }]);
  plugin.answer(WORKER, queue(3, 11, 1));
  expect((await plugin.collect('queue')).job).toMatchObject([{ state: 'running', waiting: 3 }]);
  plugin.answer(WORKER, queue(0, 14, 1));
  expect((await plugin.collect('queue')).job).toMatchObject([{ state: 'succeeded' }]);
});

test('works without an administrator and without links', async () => {
  await using plugin = await open({
    [WORKER]: reply(403, '{"response":"Forbidden."}'),
    [COLLECTIONS]: { response: [] },
  });
  expect(await plugin.collect()).toMatchObject({ stat: [{ value: 0 }, { value: 0 }], job: [] });
});

test('says what is wrong', async () => {
  await using plugin = await open({ 'GET /api/v1/config': {} });
  await expect(plugin.test()).rejects.toThrow('There is no Linkwarden at this address');
  plugin.break(reply(401, '{"response":"You must be logged in."}'));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
