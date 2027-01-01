import { openPlugin, reply, talk } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { firstChange } from '../src/collect.ts';

const folder = new URL('..', import.meta.url);
const node = (name: string, more: object = {}) => ({
  name,
  friendly_name: `${name[0]!.toUpperCase()}${name.slice(1)} sensor`,
  configuration: `${name}.yaml`,
  address: `${name}.local`,
  target_platform: 'esp32',
  deployed_version: '2025.9.0',
  current_version: '2026.12.3',
  ...more,
});
const nodes = [
  node('kitchen', { ip_addresses: ['192.0.2.20'], mac_address: '02:00:00:00:00:aa', network: 'wifi' }),
  node('garage', { offline_seconds: 60, network: 'ethernet' }),
  node('hall', { deployed_version: '2026.12.3' }),
  node('new', { deployed_version: '', friendly_name: '' }),
];
const usual = {
  'GET /devices': { configured: nodes, importable: [] },
  'GET /ping': { 'kitchen.yaml': true, 'garage.yaml': false, 'hall.yaml': true, 'new.yaml': null },
};
const open = (answers: Record<string, unknown> = {}) =>
  openPlugin(folder, {
    answers: { ...usual, ...answers },
    fields: { address: 'http://192.0.2.10:6052', user: 'alex', password: 'made-up' },
  });
const line = (data: string) => JSON.stringify({ event: 'line', data });
const exit = (code: number) => JSON.stringify({ event: 'exit', code });
const kitchen = { update: { kind: 'update', id: 'kitchen.yaml', name: 'Kitchen sensor' } };

it('tells the version and how many devices there are', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'ESPHome', version: '2026.12.3', about: '4 devices' });
});

it('explains a wrong password', async () => {
  await using plugin = await open({ 'GET /devices': reply(401, 'Authentication required') });
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
});

it('shows devices and old firmware', async () => {
  await using plugin = await open();
  const { device, update } = await plugin.collect();
  expect(device).toMatchObject([
    {
      id: 'kitchen.yaml',
      name: 'Kitchen sensor',
      state: 'online',
      network: 'wifi',
      os: 'ESPHome on ESP32',
      version: '2025.9.0',
      ips: ['192.0.2.20'],
      hostnames: ['kitchen.local'],
    },
    { state: 'offline', network: 'cable', lastSeenAt: expect.any(Number) },
    { state: 'online' },
    { name: 'new', state: 'offline' },
  ]);
  expect(update).toMatchObject([
    {
      id: 'kitchen.yaml',
      installed: '2025.9.0',
      available: '2026.12.3',
      size: 'major',
      notesLink: 'https://esphome.io/changelog/2026.12.0/',
    },
    { id: 'garage.yaml', cannot: ['updates'] },
  ]);
  expect(update![0]).not.toHaveProperty('cannot');
});

it('works without devices', async () => {
  await using plugin = await open({ 'GET /devices': { configured: [], importable: [] }, 'GET /ping': {} });
  expect(await plugin.collect()).toEqual({ device: [], update: [] });
});

it('never offers an older version', () => {
  expect(firstChange('2026.12.3', '2025.11.0')).toMatchObject({ isNewer: false });
  expect(firstChange('2026.12.3', '2026.12.3')).toBeUndefined();
  expect(firstChange('2026.11.0', '2026.12.0-dev')).toEqual({ size: 'minor', isNewer: true });
});

it('compiles and installs the firmware', async () => {
  const asked: object[] = [];
  const answer = (...frames: string[]) =>
    talk((text) => {
      asked.push(JSON.parse(text));
      return frames;
    });
  await using plugin = await open({
    'GET /compile': answer(line('\\033[32mINFO Compiling [ 40%]\\033[0m\n'), exit(0)),
    'GET /upload': answer(line('Uploading: [=====] 100% Done...\n'), exit(0)),
  });
  await plugin.call('updates.install', kitchen);
  expect(asked).toEqual([
    { type: 'spawn', configuration: 'kitchen.yaml' },
    { type: 'spawn', configuration: 'kitchen.yaml', port: 'OTA' },
  ]);
});

it('says why the firmware could not be built, and does not install it', async () => {
  await using plugin = await open({
    'GET /compile': talk(() => [line('\\033[31mERROR Platform not found: sensor.made_up\\033[0m\n'), exit(2)]),
  });
  await expect(plugin.call('updates.install', kitchen)).rejects.toThrow('ERROR Platform not found: sensor.made_up');
  expect(plugin.sent.some(({ path }) => path === '/upload')).toBe(false);
});
