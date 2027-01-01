import { fault, openPlugin, reply, series } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { pathForNew } from '../src/new.ts';
import { pathForOld, readOld, versionOf } from '../src/old.ts';

const folder = new URL('..', import.meta.url);
const A = 'http://192.0.2.20';
const B = 'http://192.0.2.21';
const C = 'http://192.0.2.22';
const plug = { gen: 3, name: 'Washer', mac: '020000000001', app: 'S2PMG3', ver: '1.6.1', auth_en: false };
const plugStatus = (more: object = {}) => ({
  'switch:0': { id: 0, output: true, apower: 42.5, aenergy: { total: 2500 }, temperature: { tC: 40.6 } },
  'switch:1': { id: 1, output: false, apower: 0, aenergy: { total: 0 } },
  'temperature:0': { id: 0, tC: 46.3 },
  'temperature:100': { id: 100, tC: 21.5 },
  sys: { available_updates: { stable: { version: '1.7.0' } } },
  wifi: { rssi: -52 },
  ...more,
});
const answers = {
  [`GET ${A}/shelly`]: plug,
  [`GET ${A}/rpc/Shelly.GetConfig`]: {
    sys: { ui_data: { consumption_types: ['', 'lights'] } },
    'switch:0': { name: null },
    'switch:1': { name: 'Hall lamp' },
  },
  [`GET ${A}/rpc/Shelly.GetStatus`]: plugStatus(),
  [`GET ${B}/shelly`]: { type: 'SHSW-PM', mac: '020000000002', auth: false, fw: '20230913-112003/v1.13.0-gcb84623' },
  [`GET ${B}/settings`]: { name: 'Porch', relays: [{ name: null, appliance_type: 'lamp' }] },
  [`GET ${B}/status`]: {
    relays: [{ ison: false }],
    meters: [{ power: 7.2, is_valid: true, total: 120_000 }],
    wifi_sta: { rssi: -60 },
    update: { has_update: true, new_version: '20230913-112003/v1.14.0-gcb84623' },
  },
  [`GET ${C}/shelly`]: { gen: 2, name: 'Meter', mac: '020000000003', app: 'Pro3EM', ver: '1.6.1' },
  [`GET ${C}/rpc/Shelly.GetConfig`]: {},
  [`GET ${C}/rpc/Shelly.GetStatus`]: {
    'em:0': { total_act_power: 2413.8 },
    'emdata:0': { total_act: 5_415_414 },
    'temperature:0': { tC: 46 },
    eth: { ip: '192.0.2.22' },
    sys: { available_updates: {} },
  },
};
const open = (more: Record<string, unknown> = {}, fields: Record<string, string> = {}) =>
  openPlugin(folder, {
    answers: { ...answers, ...more },
    fields: { address: '192.0.2.20', more: '192.0.2.21, 192.0.2.22', user: 'admin', password: 'made-up', ...fields },
  });

it('tells who it is', async () => {
  await using one = await open({}, { more: '' });
  expect(await one.test()).toEqual({ name: 'Washer', version: '1.6.1', same: '020000000001' });
  await using many = await open();
  expect(await many.test()).toMatchObject({ name: 'Shelly', about: '3 devices' });
});

it('shows new and old devices together', async () => {
  await using plugin = await open();
  const { device, light, sensor, powerMeter, update } = await plugin.collect();
  expect(device).toMatchObject([
    { id: '020000000001', name: 'Washer', state: 'online', signal: 96, macs: ['02:00:00:00:00:01'] },
    { name: 'Porch', os: 'Shelly SHSW-PM', version: '1.13.0-gcb84623' },
    { name: 'Meter', network: 'cable' },
  ]);
  expect(light).toMatchObject([
    { id: '020000000001/switch:0', name: 'Washer 1', type: 'plug', on: true },
    { id: '020000000001/switch:1', name: 'Hall lamp', type: 'light', on: false },
    { id: '020000000002/relay/0', name: 'Porch', type: 'light', on: false },
  ]);
  expect(sensor).toMatchObject([{ id: '020000000001/temperature:100', type: 'temperature', value: 21.5 }]);
  expect(powerMeter).toMatchObject([
    { name: 'Washer 1', power: 42.5, energy: 2.5, measures: 'other', within: '020000000003/em:0' },
    { name: 'Hall lamp', power: 0 },
    { name: 'Porch', power: 7.2, energy: 2 },
    { id: '020000000003/em:0', power: 2413.8, energy: 5415.414, measures: 'total' },
  ]);
  expect(update).toMatchObject([
    { id: '020000000001', installed: '1.6.1', available: '1.7.0' },
    { id: '020000000002', installed: '1.13.0-gcb84623', available: '1.14.0-gcb84623' },
  ]);
});

it('keeps a device that is gone as offline', async () => {
  await using plugin = await open({
    [`GET ${A}/rpc/Shelly.GetStatus`]: series(plugStatus(), fault('timeout')),
  });
  await plugin.collect();
  const { device, light } = await plugin.collect();
  expect(device![0]).toMatchObject({ name: 'Washer', state: 'offline' });
  expect(light![0]).toMatchObject({ name: 'Washer 1', state: 'offline', on: false });
  expect(light![2]).toMatchObject({ state: 'online' });
});

const asks = { 'www-authenticate': 'Digest qop="auth", realm="shelly-1", nonce="60dc2c69", algorithm=SHA-256' };
const locked = ({ headers }: { headers?: Record<string, string> }) =>
  /^Digest username="admin".* nc=00000001, .* response="[0-9a-f]{64}"$/.test(headers?.Authorization ?? '')
    ? {}
    : reply(401, '', asks);

it('answers the question of a locked device', async () => {
  await using plugin = await open({ [`GET ${A}/rpc/Shelly.GetConfig`]: locked }, { more: '' });
  expect(await plugin.test()).toMatchObject({ name: 'Washer' });
  expect(plugin.sent).toHaveLength(3);
});

it('explains a wrong password', async () => {
  const no = reply(401, '', { 'www-authenticate': 'Basic realm="shelly"' });
  await using plugin = await open({ [`GET ${A}/rpc/Shelly.GetConfig`]: no }, { more: '' });
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
});

it('switches new and old devices', async () => {
  await using plugin = await open({
    [`GET ${A}/rpc/Switch.Set?id=0&on=false`]: { was_on: true },
    [`GET ${B}/relay/0?turn=on`]: { ison: true },
  });
  await plugin.collect();
  await plugin.act('set', '020000000001/switch:0', { on: false });
  await plugin.act('set', '020000000002/relay/0', { on: true });
  expect(plugin.sent.filter(({ path }) => /Set|turn/.test(path ?? ''))).toHaveLength(2);
});

it('installs firmware', async () => {
  await using plugin = await open({
    [`GET ${A}/rpc/Shelly.Update?stage=stable`]: reply(200, 'null'),
    [`GET ${A}/shelly`]: series(plug, fault('refused'), { ...plug, ver: '1.7.0' }),
  });
  await plugin.collect();
  await plugin.call('updates.install', { update: { id: '020000000001' } });
}, 25_000);

it('writes the request for every kind of light', () => {
  expect(pathForNew('light:0', { level: 0 })).toBe('/rpc/Light.Set?id=0&on=false');
  expect(pathForNew('cct:0', { level: 40, temperature: 2700 })).toBe('/rpc/CCT.Set?id=0&on=true&brightness=40&ct=2700');
  expect(pathForNew('rgb:0', { color: '#ff8000' })).toBe('/rpc/RGB.Set?id=0&on=true&rgb=%5B255%2C128%2C0%5D');
  expect(pathForOld('light/0', { level: 40, temperature: 3000 })).toBe('/light/0?turn=on&brightness=40&temp=3000');
  expect(pathForOld('relay/1', { on: false })).toBe('/relay/1?turn=off');
});

it('reads old sensors and three phases', () => {
  const sensor = readOld('Door', { sensor: { state: 'open' }, tmp: { value: 20, tC: 20 }, bat: { value: 21 } }, {});
  expect(sensor).toMatchObject({ battery: 21, measures: [{ type: 'temperature' }, { type: 'door', active: true }] });
  const emeters = [100, 200, 300].map((power) => ({ power, total: 1000 }));
  expect(readOld('House', { emeters }, {}).meters).toEqual([
    { key: 'emeters', name: 'House', power: 600, energy: 3, isMain: true },
  ]);
  expect(versionOf('20230913-112003/v1.14.0-gcb84623')).toBe('1.14.0-gcb84623');
});
