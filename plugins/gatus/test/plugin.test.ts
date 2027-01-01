import { type Answers, fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:8080', user: 'alex', password: 'test' };
const recorded = await fixture(new URL('fixtures/v5.json', import.meta.url));
const open = (answers: Answers = {}) => openPlugin(folder, { answers: { ...recorded, ...answers }, fields });
const all = 'GET /api/v1/endpoints/statuses?page=1&pageSize=30';
const result = (minutes: number, success: boolean, more: object = {}) => ({
  ...{ success, duration: 12_000_000, hostname: 'app.example.com', status: 200 },
  ...{ timestamp: new Date(Date.UTC(2027, 0, 1, 10, minutes)).toISOString() },
  ...more,
});
const failed = (condition: string, more: object = {}) =>
  result(3, false, { conditionResults: [{ condition, success: false }], ...more });

test('shows checks and certificates', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Gatus', about: '5 checks' });
  const { check, certificate } = await plugin.collect();
  expect(check).toMatchObject([
    { id: '_shop', name: 'shop', state: 'down', problem: 'HTTP 200, not 404', type: 'http' },
    { id: 'media_photos', name: 'photos (media)', state: 'running', up: 100, responseTime: expect.any(Number) },
    { id: 'other_photos', name: 'photos (other)' },
    { id: 'tools_database', type: 'tcp' },
    { id: 'tools_wiki', state: 'down', up: 0, problem: 'The name is not known' },
  ]);
  expect(check![1].link).toBe('http://192.0.2.10:8080/endpoints/media_photos');
  expect(certificate).toMatchObject([{ id: 'media_photos', hosts: [expect.any(String)] }]);
});

test('tells since when, and what was expected', async () => {
  await using plugin = await open({
    [all]: [
      { name: 'a', key: '_a', results: [result(0, true), result(1, false), failed('[STATUS] (502) == 200')] },
      { name: 'b', key: '_b', results: [failed('[RESPONSE_TIME] (812) < 500')] },
      { name: 'c', key: '_c', results: [failed('[BODY].status (DOWN) == UP')] },
      { name: 'd', key: '_d', results: [] },
    ],
    'GET /metrics': reply(404),
  });
  const { check, certificate } = await plugin.collect();
  expect(check).toMatchObject([
    { since: Date.UTC(2027, 0, 1, 10, 1), problem: 'HTTP 502', type: 'http' },
    { problem: 'Response time is 812, not < 500' },
    { problem: '[BODY].status (DOWN) == UP' },
  ]);
  expect(certificate).toEqual([]);
});

test('keeps the end of a certificate still between two rounds', async () => {
  await using plugin = await open();
  const first = (await plugin.collect()).certificate![0].expiresAt;
  const line =
    'gatus_results_certificate_expiration_seconds{group="media",key="media_photos",name="photos",type="HTTP"}';
  const type = 'gatus_results_endpoint_success{group="media",key="media_photos",name="photos",type="HTTP"} 1';
  const left = (value: number) => `${type}\n${line} ${value}\n`;
  const seconds = Number(JSON.stringify(recorded).match(/expiration_seconds\{[^}]*\} ([\d.]+)/)![1]);
  plugin.answer('GET /metrics', left(seconds - 30));
  expect((await plugin.collect()).certificate![0].expiresAt).toBe(first);
  plugin.answer('GET /metrics', left(seconds + 90 * 86_400));
  expect((await plugin.collect()).certificate![0].expiresAt).toBeGreaterThan(first);
});

test('reads older response times', async () => {
  const now = Date.now();
  await using plugin = await open({
    'GET /api/v1/endpoints/media_photos/response-times/7d/history': {
      timestamps: [now - 300_000_000, now - 200_000_000, now - 100_000_000],
      values: [5, 0, 7],
    },
  });
  const read = (field: string) =>
    plugin.call('history.read', {
      item: { id: 'media_photos', kind: 'check' },
      field,
      from: now - 250_000_000,
      to: now,
      step: 3_600_000,
    });
  expect(await read('responseTime')).toEqual([[now - 100_000_000, 7]]);
  expect(await read('up')).toEqual([]);
});

test('works without checks', async () => {
  await using plugin = await open({ [all]: [] });
  expect(await plugin.collect()).toMatchObject({ check: [], certificate: [] });
});

test('says what is wrong', async () => {
  await using plugin = await open();
  plugin.break(reply(401, 'Unauthorized'));
  await expect(plugin.test()).rejects.toThrow('The user or password is wrong');
  plugin.break(reply(200, '<html>'));
  await expect(plugin.test()).rejects.toThrow('There is no Gatus');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
