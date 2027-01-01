import { openPlugin, reply, series } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { changesFor, toHex, toHue } from '../src/accessories.ts';

const folder = new URL('..', import.meta.url);
const accessory = (uniqueId: string, type: string, values: object, serviceName = uniqueId) => ({
  uniqueId,
  type,
  serviceName,
  values,
  serviceCharacteristics: Object.keys(values).map((name) => ({ type: name })),
});
const child = (name: string, more: object = {}) => ({
  status: 'ok',
  username: `0E:00:00:00:00:0${name.length}`,
  name,
  plugin: `homebridge-${name}`,
  ...more,
});
const main = { name: 'homebridge', installedVersion: '2.6.0', latestVersion: '2.6.0', updateAvailable: false };
const dummy = {
  name: 'homebridge-dummy',
  displayName: 'Dummy',
  installedVersion: '2.1.6',
  latestVersion: '2.1.8',
  updateAvailable: true,
};
const usual = {
  'GET /api/auth/settings': {
    formAuth: true,
    env: { homebridgeVersion: '2.6.0', homebridgeInstanceName: 'Homebridge', instanceId: 'made-up' },
  },
  'GET /api/auth/check': { status: 'OK' },
  'POST /api/auth/login': { access_token: 'made-up-access', expires_in: '28800' },
  'GET /api/status/homebridge': { status: 'ok' },
  'GET /api/status/homebridge-version': main,
  'GET /api/status/homebridge/child-bridges': [
    child('hue'),
    child('ring', { status: 'down' }),
    child('dummy', { status: 'down', manuallyStopped: true }),
  ],
  'GET /api/plugins': [dummy],
  'GET /api/plugins/release/homebridge-dummy': { name: 'v2.1.8', notes: '### Added' },
  'GET /api/accessories': [
    accessory(
      'lamp',
      'Lightbulb',
      { On: 1, Brightness: 60, Hue: 30, Saturation: 100, ColorTemperature: 250 },
      'Desk lamp',
    ),
    accessory('white', 'Lightbulb', { On: 0, ColorTemperature: 250 }),
    accessory('plug', 'Outlet', { On: false }),
    accessory('logic', 'Switch', { On: 1 }),
    accessory('warm', 'TemperatureSensor', { CurrentTemperature: 20.5, BatteryLevel: 14 }),
    accessory('door', 'ContactSensor', { ContactSensorState: 1 }),
    accessory('lock', 'LockMechanism', { LockCurrentState: 1 }),
    accessory('garage', 'GarageDoorOpener', { CurrentDoorState: 1 }),
    accessory('gone', 'MotionSensor', { MotionDetected: true }),
  ],
  'GET /api/accessories/layout': [
    { name: 'Default Room', isDefault: true, services: [{ uniqueId: 'plug' }] },
    {
      name: 'Office',
      services: [
        { uniqueId: 'lamp', customName: 'Lamp on the desk' },
        { uniqueId: 'gone', hidden: true },
      ],
    },
  ],
};
const open = (answers: Record<string, unknown> = {}, fields: Record<string, string> = {}) =>
  openPlugin(folder, {
    answers: { ...usual, ...answers },
    fields: { address: 'http://192.0.2.10:8581', user: 'alex', password: 'made-up', ...fields },
  });

it('tells who it is', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Homebridge', version: '2.6.0', same: 'made-up' });
});

it('signs in with a user, or without one', async () => {
  await using plugin = await open();
  expect(await plugin.call('connect.session')).toEqual({
    headers: { Authorization: 'Bearer made-up-access' },
    ttl: '475m',
  });
  await using free = await open(
    { 'POST /api/auth/noauth': { access_token: 'free', expires_in: 28800 } },
    { user: '', password: '' },
  );
  expect(await free.call('connect.session')).toMatchObject({ headers: { Authorization: 'Bearer free' } });
});

it('explains a wrong password and two-step login', async () => {
  await using wrong = await open({ 'POST /api/auth/login': reply(403, { message: 'Forbidden' }) });
  await expect(wrong.call('connect.session')).rejects.toMatchObject({ code: 'login' });
  await using twice = await open({ 'POST /api/auth/login': reply(412, { message: '2FA Code Required' }) });
  await expect(twice.call('connect.session')).rejects.toThrow('Create a user without it');
});

it('shows the bridge and its child bridges', async () => {
  await using plugin = await open();
  const { app } = await plugin.collect('bridges');
  expect(app).toMatchObject([
    { id: 'homebridge', state: 'running', version: '2.6.0' },
    { name: 'hue', state: 'running', about: 'homebridge-hue' },
    { name: 'ring', state: 'down' },
    { name: 'dummy', state: 'stopped', cannot: ['stop', 'restart'] },
  ]);
});

it('shows lights and sensors in their rooms', async () => {
  await using plugin = await open();
  const { light, sensor } = await plugin.collect('accessories');
  expect(light).toMatchObject([
    {
      name: 'Lamp on the desk',
      room: 'Office',
      on: true,
      level: 60,
      color: '#ff8000',
      modes: ['temperature', 'color'],
    },
    { id: 'white', on: false, temperature: 4000 },
    { id: 'plug', type: 'plug', on: false },
  ]);
  expect(light![2]).not.toHaveProperty('room');
  expect(sensor).toMatchObject([
    { id: 'warm', type: 'temperature', value: 20.5, unit: '°C', battery: 14 },
    { id: 'door', type: 'door', active: true },
    { id: 'lock', type: 'lock', active: false },
    { id: 'garage', type: 'door', active: false },
  ]);
});

it('works while accessories are not shared', async () => {
  await using plugin = await open({
    'GET /api/accessories': reply(400, { message: 'Homebridge must be running in insecure mode' }),
  });
  expect(await plugin.collect('accessories')).toEqual({ light: [], sensor: [] });
});

it('shows and installs updates', async () => {
  await using plugin = await open({
    'POST /api/plugins/update/homebridge-dummy': { ok: true },
    'GET /api/plugins': series([dummy], [dummy], [{ ...dummy, updateAvailable: false }]),
  });
  const { update } = await plugin.collect('updates');
  expect(update).toMatchObject([
    {
      id: 'homebridge-dummy',
      name: 'Dummy',
      installed: '2.1.6',
      available: '2.1.8',
      size: 'patch',
      notes: '### Added',
    },
  ]);
  await plugin.call('updates.install', { update: update![0] });
  expect(plugin.changes.map(({ path }) => path)).toEqual(['/api/plugins/update/homebridge-dummy']);
}, 20_000);

it('sends every action', async () => {
  await using plugin = await open({
    'PUT /api/server/restart': { ok: true },
    'PUT /api/server/restart/0E%3A00%3A00%3A00%3A00%3A03': { ok: true },
    'PUT /api/server/stop/0E%3A00%3A00%3A00%3A00%3A03': { ok: true },
    'PUT /api/server/start/0E%3A00%3A00%3A00%3A00%3A05': { ok: true },
    'PUT /api/accessories/lamp': {},
  });
  await plugin.collect('bridges', 'accessories');
  await plugin.act('set', 'lamp', { on: true, level: 40 });
  await Promise.all([
    plugin.act('restart', 'homebridge'),
    plugin.act('restart', '0E:00:00:00:00:03'),
    plugin.act('stop', '0E:00:00:00:00:03'),
    plugin.act('start', '0E:00:00:00:00:05'),
  ]);
  expect(plugin.changes.slice(0, 2).map(({ body }) => body)).toEqual([
    { characteristicType: 'On', value: true },
    { characteristicType: 'Brightness', value: 40 },
  ]);
  expect(plugin.changes).toHaveLength(6);
}, 15_000);

it('turns a wish for a light into characteristics', () => {
  expect(changesFor({ level: 0 })).toEqual([['On', false]]);
  expect(changesFor({ temperature: 4000 })).toEqual([
    ['On', true],
    ['ColorTemperature', 250],
  ]);
  expect(changesFor({ color: '#ff8000', temperature: 3000 })).toEqual([
    ['On', true],
    ['Hue', 30],
    ['Saturation', 100],
  ]);
  for (const color of ['#ff0000', '#00ff00', '#0000ff', '#ffffff']) expect(toHex(...toHue(color))).toBe(color);
});
