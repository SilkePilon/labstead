import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { describe, expect, test } from 'vitest';
import { thin } from '../src/history.ts';
import { resultOf, targetOf } from '../src/shape.ts';
import { kuma, now } from './server.ts';

const folder = new URL('..', import.meta.url);
const address = 'http://192.0.2.10:3001';
const recorded = (name: string) => fixture(new URL(`fixtures/${name}.json`, import.meta.url));

async function open(options: Parameters<typeof kuma>[0] = {}) {
  const { answers, calls } = kuma(options);
  const plugin = await openPlugin(folder, { answers, fields: { address, user: 'alex', password: 'test' } });
  return { plugin, calls, [Symbol.asyncDispose]: () => plugin.close() };
}

describe.each(['v1', 'v2'])('%s', (version) => {
  test('reads everything a key may see', async () => {
    const answers = await recorded(`metrics-${version}`);
    await using plugin = await openPlugin(folder, { answers, fields: { address, key: 'test' } });
    expect(await plugin.test()).toMatchObject({
      version: version === 'v1' ? '1.23.17' : '2.5.14',
      cannot: ['pause', 'resume', 'history'],
    });
    const { check, certificate } = await plugin.collect();
    const named = Object.fromEntries(check!.map((one) => [one.name, one]));
    expect(named).toMatchObject({
      Photos: { state: 'running', up: 100, type: 'http', target: 'https://web.home.example/' },
      Wiki: { state: 'down', up: 0 },
      'Old site': { state: 'running' },
      ...(version === 'v1' ? { Database: { type: 'tcp', target: 'web.home.example:80' } } : {}),
    });
    expect(named.Wiki.responseTime).toBeUndefined();
    expect(new Set(check!.map(({ id }) => id)).size).toBe(check!.length);
    expect(certificate).toMatchObject([{ hosts: ['web.home.example'] }]);
  });

  test('reads a public status page', async () => {
    const answers = await recorded(`page-${version}`);
    const fields = { address, page: 'https://status.example.com/status/home/' };
    await using plugin = await openPlugin(folder, { answers, fields });
    expect(await plugin.test()).toMatchObject({ about: 'Home' });
    const { check } = await plugin.collect();
    expect(check).toMatchObject([
      { id: '1', state: 'running', link: `${address}/status/home` },
      { id: '2', state: 'down' },
      { id: '3', type: 'tcp' },
      { id: '4' },
    ]);
  });
});

test('shows the days that are left of a certificate on a status page', async () => {
  const monitor = { id: 1, name: 'Photos', type: 'http', url: 'https://photos.example.com' };
  const answers = {
    'GET /api/status-page/home': {
      publicGroupList: [{ monitorList: [{ ...monitor, certExpiryDaysRemaining: 10 }] }, { monitorList: [monitor] }],
    },
    'GET /api/status-page/heartbeat/home': { heartbeatList: { 1: [{ status: 1, time: '2027-01-01 08:00:00' }] } },
  };
  await using plugin = await openPlugin(folder, { answers, fields: { address, page: 'home' } });
  const { check, certificate = [] } = await plugin.collect();
  expect(check).toHaveLength(1);
  expect(certificate).toHaveLength(0);
});

test('signs in and shows checks and certificates', async () => {
  await using lab = await open();
  expect(await lab.plugin.test()).toMatchObject({ version: '2.5.14' });
  const { check, certificate } = await lab.plugin.collect();
  expect(check).toMatchObject([
    { id: '1', state: 'running', up: 100, responseTime: 12, cannot: ['resume'], link: `${address}/dashboard/1` },
    { id: '2', state: 'down', up: 0, problem: 'HTTP 502' },
    { id: '3', state: 'stopped', problem: 'Maintenance', target: 'db.example.com:5432' },
    { id: '4', state: 'stopped', cannot: ['pause'] },
  ]);
  expect(Math.round((now - check![0].since) / 60_000)).toBe(8);
  expect(certificate).toMatchObject([
    { id: 'aabbcc', issuer: "Let's Encrypt", hosts: ['example.com', '*.example.com'], problem: 'Not trusted' },
  ]);
  expect(lab.calls[0]).toMatchObject(['login', { username: 'alex' }]);
});

test('works without any check', async () => {
  await using lab = await open({ list: {} });
  expect(await lab.plugin.collect()).toMatchObject({ check: [], certificate: [] });
});

test('pauses, and says why it could not resume', async () => {
  await using lab = await open();
  await lab.plugin.collect();
  await lab.plugin.act('pause', '1');
  expect(lab.calls).toContainEqual(['pauseMonitor', 1]);
  await expect(lab.plugin.act('resume', '4')).rejects.toThrow('You do not own this monitor');
});

test.each(['2.5.14', '1.23.17'])('reads the history of %s', async (version) => {
  await using lab = await open({ version });
  const ask = (field: string) =>
    lab.plugin.call('history.read', {
      item: { id: '1', kind: 'check' },
      field,
      from: now - 3_600_000,
      to: now,
      step: 60_000,
    }) as Promise<[number, number][]>;
  const values = (await ask('up')).map(([, value]) => value);
  expect(values).toEqual(version.startsWith('1') ? [100, 0] : [75]);
  expect(await ask('responseTime')).toHaveLength(1);
  expect(lab.calls.at(-1)![0]).toBe(version.startsWith('1') ? 'getMonitorBeats' : 'getMonitorChartData');
});

test('says what is wrong', async () => {
  await using wrong = await open({ login: { ok: false, msg: 'authIncorrectCreds' } as never });
  await expect(wrong.plugin.test()).rejects.toMatchObject({ code: 'login' });
  await using second = await open({ login: { tokenRequired: true } as never });
  await expect(second.plugin.test()).rejects.toThrow('two factors');
  await using many = await open({ login: { ok: false, msg: 'Too frequently, try again later.' } as never });
  await expect(many.plugin.test()).rejects.toMatchObject({ code: 'limit' });
  await using plugin = await openPlugin(folder, { answers: {}, fields: { address, key: 'test' } });
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toThrow('The API key is wrong');
  plugin.break(reply(200, '<html>'));
  await expect(plugin.test()).rejects.toThrow('There is no Uptime Kuma at this address');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
  await using page = await openPlugin(folder, { answers: {}, fields: { address, page: 'gone' } });
  page.break(reply(404));
  await expect(page.test()).rejects.toThrow('There is no status page "gone"');
});

test('reads values', () => {
  expect(targetOf({ type: 'push', url: 'https://', hostname: 'null' })).toBeUndefined();
  expect(resultOf({ status: 2, ping: -1 })).toMatchObject({ state: 'starting', up: 0 });
  expect(
    thin(
      [
        [0, 1],
        [5, 3],
        [12, 8],
      ],
      0,
      10,
    ),
  ).toEqual([
    [0, 2],
    [10, 8],
  ]);
});
