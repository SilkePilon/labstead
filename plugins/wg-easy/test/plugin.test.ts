import { type Answers, fixture, openPlugin, reply } from '@labstead/kit/test';
import { describe, expect, test } from 'vitest';
import type { Row } from '../../_arr/api.ts';

const folder = new URL('..', import.meta.url);
const recorded = {
  v15: await fixture(new URL('fixtures/v15.json', import.meta.url)),
  v14: await fixture(new URL('fixtures/v14.json', import.meta.url)),
};
const open = (version: 'v14' | 'v15', answers: Answers = {}) =>
  openPlugin(folder, {
    answers: { ...recorded[version], ...answers },
    fields: { address: 'http://192.0.2.10:51821', user: version === 'v15' ? 'admin' : '', password: 'test' },
  });
const client = (more: Row = {}) => ({
  id: 7,
  name: 'sams-phone',
  enabled: true,
  ipv4Address: '192.0.2.7',
  createdAt: '2026-12-01T10:00:00Z',
  expiresAt: null,
  latestHandshakeAt: new Date(Date.now() - 20_000).toISOString(),
  serverAllowedIps: [],
  transferRx: 100,
  transferTx: 200,
  ...more,
});
const soon = new Date(Date.now() + 86_400_000).toISOString();

describe('version 15', () => {
  test('connects and shows the devices', async () => {
    await using plugin = await open('v15');
    expect(await plugin.test()).toMatchObject({ name: 'wg-easy', about: '2 devices', cannot: [] });
    const { device } = await plugin.collect();
    expect(device).toMatchObject([
      { id: '2', name: 'laptop', state: 'offline', type: 'laptop' },
      { id: '1', name: 'sams-phone', type: 'phone', network: 'private' },
    ]);
  });

  test('tells who is connected, blocked or ends soon', async () => {
    await using plugin = await open('v15', {
      'GET /api/client': [
        client(),
        client({ id: 8, enabled: false }),
        client({
          id: 9,
          latestHandshakeAt: '2026-12-31T10:00:00Z',
          expiresAt: soon,
          serverAllowedIps: ['198.51.100.0/24'],
        }),
      ],
      'GET /api/information': '{"currentRelease":"15.4.0","updateAvailable":false}',
    });
    expect(await plugin.test()).toMatchObject({ version: '15.4.0' });
    expect((await plugin.collect()).device).toMatchObject([
      { state: 'online', connection: 'direct', cannot: ['extend'] },
      { state: 'blocked' },
      { state: 'offline', expiresAt: Date.parse(soon), routes: ['198.51.100.0/24'], cannot: [] },
    ]);
  });

  test('blocks, allows, keeps and removes a device', async () => {
    const full = client({ expiresAt: soon, mtu: 1420 });
    await using plugin = await open('v15', {
      'GET /api/client': [full],
      'GET /api/client/7': full,
      'POST /api/client/7': { success: true },
      'POST /api/client/7/disable': { success: true },
      'POST /api/client/7/enable': { success: true },
      'DELETE /api/client/7': { success: true },
    });
    await plugin.collect();
    for (const action of ['block', 'unblock', 'extend', 'remove']) await plugin.act(action, '7');
    expect(plugin.changes.map(({ method, path }) => `${method} ${path}`)).toEqual([
      'POST /api/client/7/disable',
      'POST /api/client/7/enable',
      'POST /api/client/7',
      'DELETE /api/client/7',
    ]);
    expect(plugin.changes[2]!.body).toMatchObject({ name: 'sams-phone', mtu: 1420, expiresAt: null });
    expect(plugin.changes.every(({ headers }) => headers?.Origin === 'http://192.0.2.10:51821')).toBe(true);
  });

  test('says that the password is wrong', async () => {
    await using plugin = await open('v15', { 'GET /api/client': reply(401, { statusCode: 401 }) });
    await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  });
});

describe('version 14', () => {
  test('shows devices and blocks them, with the password as it is', async () => {
    await using plugin = await open('v14', {
      'GET /api/wireguard/client': [client({ id: 'a-b', address: '192.0.2.9', ipv4Address: undefined })],
      'POST /api/wireguard/client/a-b/disable': { success: true },
    });
    expect(await plugin.test()).toMatchObject({ version: '14', about: '1 device', cannot: ['extend'] });
    expect((await plugin.collect()).device).toMatchObject([{ id: 'a-b', state: 'online', ips: ['192.0.2.9'] }]);
    await plugin.act('block', 'a-b');
    expect(plugin.changes.map(({ path }) => path)).toEqual(['/api/wireguard/client/a-b/disable']);
    expect(plugin.changes[0]!.headers!.Authorization).not.toMatch(/^Basic/);
  });

  test('says that the password is wrong', async () => {
    await using plugin = await open('v14', { 'GET /api/wireguard/client': reply(500, { statusCode: 500 }) });
    await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  });
});

test('says when there is no wg-easy', async () => {
  await using plugin = await open('v15', { 'GET /api/session': '<html></html>' });
  await expect(plugin.test()).rejects.toThrow('There is no wg-easy at this address');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
