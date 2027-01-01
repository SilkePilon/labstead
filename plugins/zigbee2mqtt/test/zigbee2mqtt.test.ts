import { openPlugin, talk } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import type { Values, ZigbeeDevice } from '../src/shapes.ts';

const folder = new URL('..', import.meta.url);
const ieee = (number: number) => `0x00158d000000000${number}`;
const numeric = (property: string, unit: string, category?: string) => ({
  type: 'numeric',
  name: property,
  property,
  unit,
  ...(category ? { category } : {}),
});
const binary = (property: string, value_on: unknown = true, category?: string) => ({
  type: 'binary',
  name: property,
  property,
  value_on,
  ...(category ? { category } : {}),
});
const device = (
  number: number,
  friendly_name: string,
  exposes: object[],
  more: Partial<ZigbeeDevice> = {},
): ZigbeeDevice =>
  ({
    ieee_address: ieee(number),
    type: 'EndDevice',
    friendly_name,
    disabled: false,
    definition: { vendor: 'Example', model: `M${number}`, exposes },
    ...more,
  }) as ZigbeeDevice;
const battery = numeric('battery', '%', 'diagnostic');

const devices = [
  device(0, 'Coordinator', [], { type: 'Coordinator' }),
  device(1, 'Bedroom', [battery, numeric('temperature', '°C'), numeric('humidity', '%')]),
  device(2, 'Front door', [battery, binary('contact', false)]),
  device(3, 'Hall', [battery, binary('occupancy'), binary('presence')]),
  device(4, 'Remote', [battery]),
  device(5, 'Plug', [numeric('device_temperature', '°C', 'diagnostic')]),
  device(6, 'Old', [], { disabled: true }),
  device(7, 'Radiator', [{ type: 'climate', features: [numeric('local_temperature', '°C')] }]),
  device(8, 'Cellar', [binary('battery_low', true, 'diagnostic'), binary('water_leak')]),
];
const values: Record<string, Values> = {
  Bedroom: { temperature: 19.3, humidity: 52, battery: 91, linkquality: 255, last_seen: '2027-01-01T08:00:00+01:00' },
  'Front door': { contact: false, battery: 12 },
  Hall: { occupancy: true, presence: true, battery: 70 },
  Remote: { battery: 44 },
  Plug: {
    device_temperature: 33,
    update: { state: 'available', installed_version: 1, latest_version: 2, latest_release_notes: 'Better' },
  },
  Old: {},
  Radiator: { local_temperature: 20.5 },
  Cellar: { battery_low: true, water_leak: false },
};
const info = { version: '2.15.0', coordinator: { ieee_address: '0x00124b0000000000' }, permit_join: false };

function open(list = devices, refuse?: string) {
  const asked: { topic: string; payload: Record<string, unknown> }[] = [];
  const answer = (text: string) => {
    const { topic, payload } = JSON.parse(text) as (typeof asked)[number];
    asked.push({ topic, payload });
    const { transaction } = payload;
    const reply = refuse ? { status: 'error', error: refuse, data: {}, transaction } : { status: 'ok', transaction };
    return [JSON.stringify({ topic: topic.replace('/request/', '/response/'), payload: reply })];
  };
  const first = [
    { topic: 'bridge/info', payload: info },
    { topic: 'bridge/devices', payload: list },
    { topic: 'Hall/availability', payload: { state: 'offline' } },
    { topic: 'Remote/availability', payload: 'online' },
    ...Object.entries(values).map(([topic, payload]) => ({ topic, payload })),
  ].map((message) => JSON.stringify(message));
  return { asked, answer, first };
}

async function start(list = devices, refuse?: string) {
  const { asked, answer, first } = open(list, refuse);
  const plugin = await openPlugin(folder, {
    answers: { 'GET /api': talk(answer, { greeting: first }) },
    fields: { address: 'http://192.0.2.10:8080', token: 'made-up-token' },
  });
  return { plugin, asked, [Symbol.asyncDispose]: () => plugin.close() };
}

it('tells who it is', async () => {
  await using lab = await start();
  expect(await lab.plugin.test()).toMatchObject({
    name: 'Zigbee2MQTT',
    version: '2.15.0',
    same: '0x00124b0000000000',
  });
});

it('explains that something else answers', async () => {
  await using plugin = await openPlugin(folder, {
    answers: { 'GET /api': talk(() => [], { greeting: ['{}'] }) },
    fields: { address: 'http://192.0.2.10:8080' },
  });
  await expect(plugin.test()).rejects.toThrow('There is no Zigbee2MQTT at this address');
});

it('shows devices, and which are gone', async () => {
  await using lab = await start();
  const { device: found } = await lab.plugin.collect();
  expect(found!.map(({ name }) => name)).toEqual([
    'Bedroom',
    'Front door',
    'Hall',
    'Remote',
    'Plug',
    'Radiator',
    'Cellar',
  ]);
  expect(found![0]).toMatchObject({
    id: ieee(1),
    state: 'online',
    signal: 100,
    os: 'Example M1',
    lastSeenAt: Date.parse('2027-01-01T07:00:00Z'),
  });
  expect(found![2]).toMatchObject({ state: 'offline' });
});

it('shows what people look at from sensors', async () => {
  await using lab = await start();
  const { sensor, issue } = await lab.plugin.collect();
  expect(sensor).toMatchObject([
    { id: `${ieee(1)}/temperature`, type: 'temperature', value: 19.3, unit: '°C', battery: 91 },
    { id: `${ieee(1)}/humidity`, type: 'humidity', value: 52 },
    { type: 'door', active: true, battery: 12 },
    { type: 'motion', active: true, state: 'offline' },
    { id: `${ieee(4)}/battery`, type: 'other', battery: 44 },
    { type: 'temperature', value: 20.5 },
    { type: 'water', active: false },
  ]);
  expect(sensor![1]).not.toHaveProperty('battery');
  expect(issue).toMatchObject([{ name: 'Battery of Cellar', level: 'look' }]);
});

it('shows and installs firmware', async () => {
  await using lab = await start();
  const { update } = await lab.plugin.collect();
  expect(update).toMatchObject([
    { id: ieee(5), name: 'Plug', state: 'ready', type: 'firmware', installed: '1', available: '2', notes: 'Better' },
  ]);
  await lab.plugin.call('updates.install', { update: update![0] });
  expect(lab.asked).toMatchObject([{ topic: 'bridge/request/device/ota_update/update', payload: { id: ieee(5) } }]);
});

it('says why firmware was not installed', async () => {
  await using lab = await start(devices, "OTA update of 'Plug' failed (Timeout)");
  await expect(lab.plugin.call('updates.install', { update: { id: ieee(5) } })).rejects.toThrow('Timeout');
});

it('lets devices join and restarts', async () => {
  await using lab = await start();
  await lab.plugin.act('join', undefined, { time: 60_000 });
  await lab.plugin.act('join');
  await lab.plugin.act('stopJoin');
  await lab.plugin.act('restartBridge');
  expect(lab.asked.map(({ topic, payload: { time } }) => [topic, time])).toEqual([
    ['bridge/request/permit_join', 60],
    ['bridge/request/permit_join', 120],
    ['bridge/request/permit_join', 0],
    ['bridge/request/restart', undefined],
  ]);
});

it('works without devices', async () => {
  await using lab = await start([devices[0]!]);
  expect(Object.values(await lab.plugin.collect()).flat()).toEqual([]);
});
