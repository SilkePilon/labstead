import { openPlugin, reply, type Sent, series } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:8000', key: 'test' };
const settings = {
  type: 'wireguard',
  provider: { name: 'mullvad', server_selection: { vpn: 'wireguard', countries: ['switzerland', 'sweden'] } },
};
const place = { public_ip: '198.51.100.7', region: 'Zurich', country: 'Switzerland', city: 'Zürich' };
const answers = {
  'GET /v1/version': { version: 'v3.41.4', commit: '4c41497', created: '2026-12-31T01:55:48.883Z' },
  'GET /v1/vpn/status': { status: 'running' },
  'GET /v1/vpn/settings': settings,
  'GET /v1/publicip/ip': place,
  'GET /v1/portforward': { port: 5914, ports: [5914] },
  'PUT /v1/vpn/status': ({ body }: Sent) => ({ outcome: (body as { status: string }).status }),
  'PUT /v1/vpn/settings': 'running',
};
const open = (more = {}, options = {}) => openPlugin(folder, { answers: { ...answers, ...more }, fields, ...options });

test('shows the tunnel', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Gluetun', version: '3.41.4' });
  const [vpn] = (await plugin.collect()).vpn!;
  expect(vpn).toMatchObject({
    state: 'running',
    provider: 'Mullvad',
    server: 'Zürich',
    country: 'Switzerland',
    publicIp: '198.51.100.7',
    port: 5914,
    killSwitch: true,
    servers: [{ id: 'Switzerland' }, { id: 'Sweden' }],
  });
  expect((await plugin.collect()).vpn![0]!.since).toBe(vpn!.since);
});

test.each([
  ['stopped', place, 'stopped'],
  ['crashed', { public_ip: '' }, 'down'],
  ['starting', { public_ip: '' }, 'starting'],
  ['running', { public_ip: '' }, 'starting'],
])('reads the state %s', async (status, found, state) => {
  await using plugin = await open({ 'GET /v1/vpn/status': { status }, 'GET /v1/publicip/ip': found });
  expect((await plugin.collect()).vpn).toMatchObject([{ state }]);
});

test('calls the tunnel down when its address is gone', async () => {
  await using plugin = await open({ 'GET /v1/publicip/ip': series(place, { public_ip: '' }) });
  await plugin.collect();
  expect((await plugin.collect()).vpn).toMatchObject([{ state: 'down', problem: 'No connection to the server' }]);
});

test('changes the country and goes back to all of them', async () => {
  await using plugin = await open({ 'GET /v1/vpn/settings': series(settings, settings) });
  await plugin.collect();
  expect((await plugin.act('change', 'vpn', { server: 'Sweden' })).notes).toEqual([
    'Connected through Zürich, Switzerland',
  ]);
  await plugin.act('change', 'vpn');
  const countries = (list: string[]) => ({ provider: { server_selection: { countries: list } } });
  expect(plugin.changes.map(({ body }) => body)).toEqual([
    countries(['Sweden']),
    { status: 'stopped' },
    { status: 'running' },
    countries(['Switzerland', 'Sweden']),
    { status: 'stopped' },
    { status: 'running' },
  ]);
});

test('works with a key that only sees the state, and with the older path of the port', async () => {
  await using plugin = await open({
    'GET /v1/vpn/settings': reply(401),
    'GET /v1/publicip/ip': reply(401),
    'GET /v1/portforward': reply(404),
    'GET /v1/openvpn/portforwarded': { port: 4000 },
  });
  expect((await plugin.collect()).vpn).toMatchObject([{ state: 'running', port: 4000 }]);
});

test('says what is wrong', async () => {
  await using plugin = await open();
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break(reply(404));
  await expect(plugin.test()).rejects.toThrow('older than 3.39');
  plugin.break(reply(200, '<html>'));
  await expect(plugin.test()).rejects.toThrow('There is no Gluetun at this address');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
