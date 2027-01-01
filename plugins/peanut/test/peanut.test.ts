import { openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:8080', user: 'alex', password: 'secret-password' };
const device = {
  'battery.charge': 97,
  'battery.runtime': 2340,
  'device.mfr': 'Eaton',
  'device.model': '5E 1100i',
  'ups.load': 23,
  'ups.realpower.nominal': '660',
  'ups.status': 'OL CHRG',
  'peanut.device_id': 'rack',
  'peanut.server': 'nut:3493',
};
const answers = {
  'GET /api/v1/info': { name: 'peanut', version: '6.5.0' },
  'GET /api/v1/devices?meta=true': [device],
  'GET /api/v1/devices/rack/commands': ['beeper.mute', 'test.battery.start'],
  'POST /api/v1/devices/rack/command/test.battery.start': 'ok',
  'POST /api/v1/devices/rack/command/beeper.mute': 'ok',
};
const open = (more: Record<string, unknown> = {}) => openPlugin(folder, { answers: { ...answers, ...more }, fields });

it('shows every UPS', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ version: '6.5.0', about: '1 UPS' });
  const { ups, issue, event } = await plugin.collect();
  expect(ups).toMatchObject([
    { id: 'rack', name: 'Eaton 5E 1100i', charge: 97, runtime: 2_340_000, onBattery: false, cannot: [] },
  ]);
  expect([issue, event]).toEqual([[], []]);
});

it('runs the commands the UPS knows', async () => {
  await using plugin = await open();
  await plugin.collect();
  await plugin.act('test', 'rack');
  await plugin.act('mute', 'rack');
  expect(plugin.changes.map(({ method, path }) => `${method} ${path}`)).toEqual([
    'POST /api/v1/devices/rack/command/test.battery.start',
    'POST /api/v1/devices/rack/command/beeper.mute',
  ]);
});

it('works without a UPS and without commands', async () => {
  await using empty = await open({ 'GET /api/v1/devices?meta=true': [] });
  expect(await empty.test()).toMatchObject({ about: '0 UPSes' });
  expect((await empty.collect()).ups).toEqual([]);
  await using plain = await open({ 'GET /api/v1/devices/rack/commands': reply(404, { error: 'Device not found' }) });
  expect((await plain.collect()).ups).toMatchObject([{ cannot: ['test', 'mute'] }]);
});

it('says what is wrong', async () => {
  await using plugin = await open();
  plugin.break(reply(401, 'Unauthorized'));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  await using other = await open({ 'GET /api/v1/info': { name: 'other' } });
  await expect(other.test()).rejects.toThrow('This is not PeaNUT');
});
