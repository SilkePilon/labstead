import { type Answers, openPlugin, reply, series } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { banned, devices, gateway, health, laptop, network, ok, phone, point, switchMac } from './answers.ts';

const folder = new URL('..', import.meta.url);
const address = 'https://192.0.2.10:8443';
const account = { address, user: 'labstead', password: 'made-up' };
const open = (answers: Answers = {}, fields: Record<string, string> = account) =>
  openPlugin(folder, { answers: { ...network(), ...answers }, fields, settings: { days: 7 } });
const bodies = (plugin: Awaited<ReturnType<typeof open>>) =>
  plugin.changes.map(({ path, body }) => [path, body] as const);

test('connects and tells what an account may do', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({
    name: 'UniFi Network',
    version: '10.6.111',
    same: 'made-up',
    cannot: [],
  });
  await using reader = await open(network('', 'readonly'));
  expect(await reader.test()).toMatchObject({ cannot: expect.arrayContaining(['block', 'reboot']) });
  await using garden = await open({ 'GET /api/s/x1y2/stat/sysinfo': ok([{}]) }, { ...account, site: 'garden' });
  expect(await garden.test()).toMatchObject({ cannot: expect.arrayContaining(['block']) });
  await using lost = await open({}, { ...account, site: 'Attic' });
  await expect(lost.test()).rejects.toThrow('There is no site called Attic');
});

test('shows access points, switches and gateways with their firmware', async () => {
  await using plugin = await open();
  const { machine = [], update } = await plugin.collect('gear');
  expect(machine.map(({ name, shape, state }) => [name, shape, state])).toEqual([
    ['USG 3P', 'router', 'online'],
    ['US 48 PoE 750W', 'switch', 'online'],
    ['AC HD', 'accessPoint', 'online'],
    ['U6 Enterprise', 'accessPoint', 'offline'],
  ]);
  expect(machine[0]).toMatchObject({ cpu: 14, memoryUsed: 150_000_000, temperature: 62.5, cannot: ['cyclePort'] });
  expect(machine[1]).toMatchObject({ temperature: 43, cannot: [] });
  expect(machine[2]!.temperature).toBeUndefined();
  expect(machine[3]).toMatchObject({ since: 1_798_806_153_592 });
  expect(update).toMatchObject([{ installed: '4.0.21', available: '6.6.55', machines: [point], type: 'firmware' }]);
});

test('shows devices that are there, blocked ones and the ones of the last days', async () => {
  await using plugin = await open();
  await plugin.collect('gear');
  const { device = [] } = await plugin.collect('clients');
  expect(device.map(({ name, state }) => [name, state])).toEqual([
    ['Phone of Alex', 'online'],
    ['192.0.2.4', 'online'],
    ['printer', 'offline'],
    ['stranger', 'blocked'],
  ]);
  expect(device[0]).toMatchObject({
    ...{ id: phone, macs: [phone], ips: ['192.0.2.84'], type: 'phone', network: 'wifi', through: 'AC HD' },
    ...{ signal: 80, download: 3357, upload: 495, maker: 'LG', addedAt: 1_798_700_000_000 },
  });
  expect(device[1]).toMatchObject({
    ...{ id: laptop, network: 'cable', through: 'US 48 PoE 750W, port 2', download: 7951, tags: ['Guest'] },
    ...{ cannot: ['reconnect'], maker: 'Apple' },
  });
  await plugin.collect('clients');
  expect(plugin.sent.filter(({ path }) => path?.endsWith('list/user'))).toHaveLength(1);
});

test('shows the internet line, and nothing without a gateway', async () => {
  await using plugin = await open();
  const { internet } = await plugin.collect('internet');
  expect(internet).toMatchObject([
    {
      ...{ state: 'online', latency: 9, download: 19_465, upload: 34_263, publicIp: '198.51.100.7' },
      ...{ provider: 'Example Internet', testDownload: 100_000_000, testUpload: 12_500_000 },
    },
  ]);
  plugin.answer('GET /api/s/default/stat/health', ok(health({ status: 'error' })));
  expect((await plugin.collect('internet')).internet).toMatchObject([{ state: 'offline' }]);
  plugin.answer('GET /api/s/default/stat/health', ok([{ subsystem: 'wan', num_gw: 0, status: 'unknown' }]));
  expect((await plugin.collect('internet')).internet).toEqual([]);
});

test('works with an empty network', async () => {
  const empty = Object.fromEntries(
    ['stat/device', 'stat/sta', 'list/user'].map((path) => [`GET /api/s/default/${path}`, ok()]),
  );
  await using plugin = await open(empty);
  expect(await plugin.collect('gear', 'clients')).toMatchObject({ machine: [], update: [], device: [] });
});

test('blocks, allows and reconnects a device', async () => {
  await using plugin = await open();
  await plugin.collect('clients');
  await plugin.act('block', phone);
  await plugin.act('unblock', banned);
  await plugin.act('reconnect', phone);
  const path = '/api/s/default/cmd/stamgr';
  expect(bodies(plugin)).toEqual([
    [path, { cmd: 'block-sta', mac: phone }],
    [path, { cmd: 'unblock-sta', mac: banned }],
    [path, { cmd: 'kick-sta', mac: phone }],
  ]);
});

test('restarts hardware and turns a port off and on', async () => {
  await using plugin = await open();
  await plugin.collect('gear');
  await plugin.act('reboot', point);
  await plugin.act('cyclePort', switchMac, { port: 1 });
  const path = '/api/s/default/cmd/devmgr';
  expect(bodies(plugin)).toEqual([
    [path, { cmd: 'restart', mac: point }],
    [path, { cmd: 'power-cycle', mac: switchMac, port_idx: 1 }],
  ]);
  const refusal = { meta: { rc: 'error', msg: 'api.err.InvalidTargetPort' }, data: [] };
  plugin.answer(`POST ${path}`, reply(400, refusal));
  await expect(plugin.act('cyclePort', switchMac, { port: 1 })).rejects.toThrow('This port does not give power');
  plugin.answer(`POST ${path}`, reply(403, { meta: { rc: 'error', msg: 'api.err.NoPermission' }, data: [] }));
  await expect(plugin.act('reboot', point)).rejects.toMatchObject({ code: 'denied' });
});

test('uses the official API of a console for restarts', async () => {
  const api = '/proxy/network/integration/v1';
  const page = (data: object[]) => ({ offset: 0, limit: 200, count: data.length, totalCount: data.length, data });
  const device = `${api}/sites/s-1/devices/d-1`;
  const answers = {
    ...network('/proxy/network'),
    [`GET ${api}/sites`]: page([{ id: 's-1', internalReference: 'default', name: 'Default' }]),
    [`GET ${api}/sites/s-1/devices`]: page([
      { id: 'd-2', macAddress: gateway },
      { id: 'd-1', macAddress: switchMac.toUpperCase() },
    ]),
    [`POST ${device}/actions`]: '',
    [`POST ${device}/interfaces/ports/1/actions`]: '',
  };
  await using plugin = await open(answers, { address, key: 'made-up-key' });
  expect(await plugin.test()).toMatchObject({ version: '10.6.111', cannot: [] });
  await plugin.collect('gear');
  await plugin.act('reboot', switchMac);
  await plugin.act('cyclePort', switchMac, { port: 1 });
  expect(bodies(plugin)).toEqual([
    [`${device}/actions`, { action: 'RESTART' }],
    [`${device}/interfaces/ports/1/actions`, { action: 'POWER_CYCLE' }],
  ]);
});

test('installs firmware and waits for the new version', async () => {
  await using plugin = await open();
  await plugin.collect('gear');
  const before = devices().find(({ mac }) => mac === point)!;
  plugin.answer(
    `GET /api/s/default/stat/device/${encodeURIComponent(point)}`,
    series(ok([before]), ok([{ ...before, version: '6.6.55.15189' }])),
  );
  await plugin.call('updates.install', { update: { id: `firmware/${point}`, kind: 'update' } });
  expect(bodies(plugin)).toEqual([['/api/s/default/cmd/devmgr', { cmd: 'upgrade', mac: point }]]);
});

test('runs a speed test and waits for its end', async () => {
  await using plugin = await open({ 'POST /api/s/default/cmd/devmgr/speedtest': ok() });
  await plugin.collect('internet');
  plugin.answer(
    'GET /api/s/default/stat/health',
    series(ok(health()), ok(health({ speedtest_lastrun: 1_798_800_000 }))),
  );
  await plugin.act('test', 'internet');
  expect(bodies(plugin)).toEqual([['/api/s/default/cmd/devmgr/speedtest', {}]]);
});

test('signs in to UniFi Network and to a console', async () => {
  const json = { username: 'labstead', password: expect.anything() };
  await using plugin = await open({ 'POST /api/login': ok() });
  expect(await plugin.call('connect.session')).toMatchObject({ headers: {}, ttl: '1h' });
  expect(plugin.changes).toMatchObject([{ path: '/api/login', body: json }]);
  plugin.answer('POST /api/login', reply(400, { meta: { rc: 'error', msg: 'api.err.Invalid' }, data: [] }));
  await expect(plugin.call('connect.session')).rejects.toMatchObject({ code: 'login' });

  await using console = await open({
    ...network('/proxy/network'),
    'GET /': '<title>UniFi OS</title>',
    'POST /api/auth/login': reply(200, {}, { 'x-csrf-token': 'made-up' }),
  });
  expect(await console.call('connect.session')).toMatchObject({ headers: { 'X-CSRF-Token': 'made-up' } });
  expect(await console.test()).toMatchObject({ version: '10.6.111' });
  console.answer('POST /api/auth/login', reply(499));
  await expect(console.call('connect.session')).rejects.toThrow('two-factor login');
});

test('says what is wrong with the connection', async () => {
  await using plugin = await open();
  plugin.answer('GET /api/self/sites', '<html></html>');
  await expect(plugin.test()).rejects.toThrow('There is no UniFi Network at this address');
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
});
