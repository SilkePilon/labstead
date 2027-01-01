import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const answers = await fixture(new URL('fixtures/v2.json', import.meta.url));
const open = (more = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:8080', key: 'test' },
  });

test('shows recorded counts, the refresh and a feed that fails', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '2.3.7' });
  expect((await plugin.collect('unread')).stat).toMatchObject([{ id: 'unread', value: 9 }]);
  const { stat, job, issue } = await plugin.collect('feeds');
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['unread', 9],
    ['feeds', 3],
  ]);
  expect(job).toMatchObject([{ state: 'succeeded', lastAt: expect.any(Number), nextAt: expect.any(Number) }]);
  expect(issue).toMatchObject([{ name: '1 feed fails', count: 1, level: 'look' }]);
  expect((await plugin.collect('feeds')).issue![0]!.since).toBe(issue![0]!.since);
  expect(JSON.stringify([stat, job, issue])).not.toContain('Feed one');
});

test('ignores single failures and feeds that are off', async () => {
  await using plugin = await open({
    'GET /v1/feeds': [
      { id: 1, parsing_error_count: 1, disabled: false, checked_at: '2027-01-01T11:00:00Z' },
      { id: 2, parsing_error_count: 9, disabled: true, checked_at: '0001-01-01T00:00:00Z' },
    ],
  });
  const { issue, job } = await plugin.collect('feeds');
  expect(issue).toEqual([]);
  expect(job).toMatchObject([{ lastAt: Date.parse('2027-01-01T11:00:00Z') }]);
});

test('works without feeds', async () => {
  await using plugin = await open({ 'GET /v1/feeds': [], 'GET /v1/feeds/counters': { reads: {}, unreads: {} } });
  expect(await plugin.collect()).toMatchObject({ stat: [{ value: 0 }, { value: 0 }], job: [], issue: [] });
});

test('refreshes feeds', async () => {
  await using plugin = await open({ 'PUT /v1/feeds/refresh': reply(204) });
  await plugin.collect('feeds');
  await plugin.act('run', 'refresh');
  expect(plugin.changes.map(({ method, path }) => `${method} ${path}`)).toEqual(['PUT /v1/feeds/refresh']);
});

test('says what is wrong', async () => {
  await using plugin = await open({ 'GET /v1/version': '<html></html>' });
  await expect(plugin.test()).rejects.toThrow('There is no Miniflux at this address');
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
