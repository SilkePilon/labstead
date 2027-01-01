import { type Answers, fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'https://headscale.example.com', key: 'test' };
const recorded = await fixture(new URL('fixtures/v0.29.json', import.meta.url));
const open = (answers: Answers = {}) => openPlugin(folder, { answers: { ...recorded, ...answers }, fields });
const ready = async (answers: Answers = {}) => {
  const plugin = await open(answers);
  await plugin.collect();
  return plugin;
};
const node = (more: object) => ({
  id: '7',
  name: 'phone',
  givenName: 'phone',
  user: { name: 'sam' },
  online: false,
  ipAddresses: ['100.64.0.7'],
  tags: [],
  approvedRoutes: [],
  availableRoutes: [],
  createdAt: '2026-12-01T10:00:00Z',
  lastSeen: '2026-12-30T10:00:00Z',
  expiry: null,
  ...more,
});
const soon = new Date(Date.now() + 3 * 86_400_000).toISOString();

test('connects and shows the devices', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ version: '0.29.9', about: '2 devices', cannot: [] });
  const { device, issue } = await plugin.collect();
  expect(device).toMatchObject([
    { name: 'laptop', state: 'online', type: 'laptop', owner: 'alex', network: 'private' },
    { name: 'nas', state: 'online', type: 'nas', exitNode: true, routes: ['192.0.2.0/24'], tags: ['server'] },
  ]);
  expect(device![1].owner).toBeUndefined();
  expect(issue).toEqual([]);
});

test('knows expired keys, keys that expire and zero dates', async () => {
  await using plugin = await open({
    'GET /api/v1/node': {
      nodes: [
        node({ expiry: soon }),
        node({ id: '8', expiry: '2026-12-02T10:00:00Z' }),
        node({ id: '9', expiry: '0001-01-01T00:00:00Z' }),
      ],
    },
  });
  const { device } = await plugin.collect();
  expect(device).toMatchObject([
    { state: 'offline', type: 'phone', expiresAt: Date.parse(soon), cannot: [], owner: 'sam' },
    { state: 'blocked', cannot: ['extend'] },
    { state: 'offline', cannot: ['extend'] },
  ]);
  expect(device![1].expiresAt).toBeUndefined();
});

test('offers routes that wait and allows them', async () => {
  const waiting = node({ availableRoutes: ['198.51.100.0/24', '0.0.0.0/0', '::/0'], approvedRoutes: ['::/0'] });
  await using plugin = await ready({
    'GET /api/v1/node': { nodes: [waiting] },
    'POST /api/v1/node/7/approve_routes': {},
  });
  const { issue } = await plugin.collect();
  expect(issue).toMatchObject([{ id: 'routes:7', why: '198.51.100.0/24, exit node', level: 'look' }]);
  await plugin.act('allowRoutes', 'routes:7');
  expect(plugin.changes.at(-1)!.body).toEqual({ routes: ['::/0', '198.51.100.0/24', '0.0.0.0/0'] });
});

test('blocks, allows, keeps and removes a device', async () => {
  await using plugin = await ready({
    'GET /api/v1/node': { nodes: [node({ expiry: soon })] },
    'POST /api/v1/node/7/expire': {},
    'DELETE /api/v1/node/7': {},
  });
  await plugin.act('block', 'device:7');
  await plugin.act('unblock', 'device:7');
  await plugin.act('extend', 'device:7');
  await plugin.act('remove', 'device:7');
  expect(plugin.changes.map(({ method, path, query }) => [method, path, query?.disableExpiry])).toEqual([
    ['POST', '/api/v1/node/7/expire', undefined],
    ['POST', '/api/v1/node/7/expire', true],
    ['POST', '/api/v1/node/7/expire', true],
    ['DELETE', '/api/v1/node/7', undefined],
  ]);
});

test('never signs a device out on an old version when its key should stay', async () => {
  await using plugin = await ready({
    'GET /version': { version: 'v0.28.0' },
    'GET /api/v1/node': { nodes: [node({ expiry: soon })] },
  });
  expect(await plugin.test()).toMatchObject({ version: '0.28.0', cannot: ['extend', 'unblock'] });
  await expect(plugin.act('extend', 'device:7')).rejects.toThrow('0.29');
  expect(plugin.changes).toEqual([]);
  plugin.answer('GET /version', reply(404));
  await expect(plugin.act('extend', 'device:7')).rejects.toThrow('0.29');
});

test('works without devices and says what is wrong', async () => {
  await using plugin = await open({ 'GET /api/v1/node': { nodes: [] } });
  expect((await plugin.collect()).device).toEqual([]);
  plugin.answer('GET /api/v1/node', reply(401, 'Unauthorized'));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.answer('GET /api/v1/node', '<html></html>');
  await expect(plugin.test()).rejects.toThrow('There is no Headscale at this address');
});
