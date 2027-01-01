import { openPlugin, reply, series } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { requestFor } from '../src/lights.ts';
import { changed } from '../src/states.ts';
import { device, empty, family, large, put, serve, type World } from './server.ts';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:8123', token: 'made-up-token' };

async function open(world: World, more: Record<string, unknown> = {}) {
  const { answers, calls } = serve(world);
  const plugin = await openPlugin(folder, { answers: { ...answers, ...more }, fields });
  const services = () =>
    calls
      .filter(({ type }) => type === 'call_service')
      .map(({ domain, service, service_data, target }) => [domain, service, service_data, target]);
  return { plugin, calls, services, [Symbol.asyncDispose]: () => plugin.close() };
}
const named = <T extends { id: string }>(list: T[] | undefined, id: string) => list?.find((one) => one.id === id);
const ids = (list: { id: string }[] | undefined) => list?.map(({ id }) => id);

it('tells who it is', async () => {
  await using lab = await open(empty());
  expect(await lab.plugin.test()).toMatchObject({ name: 'Home', version: '2026.12.4', same: 'user-1' });
});

it('explains a wrong token and an old version', async () => {
  await using wrong = await open({ ...empty(), locked: true });
  await expect(wrong.plugin.test()).rejects.toMatchObject({ code: 'login' });
  await using old = await open({ ...empty(), version: '2022.11.1' });
  await expect(old.plugin.test()).rejects.toThrow('Home Assistant 2023.3 or newer is needed');
});

it('shows an empty home', async () => {
  await using lab = await open(empty());
  const found = await lab.plugin.collect();
  expect(Object.values(found).flat()).toEqual([]);
});

it('keeps the last values while Home Assistant starts', async () => {
  await using lab = await open({ ...empty(), running: 'STARTING' });
  await expect(lab.plugin.collect('home')).rejects.toThrow('Home Assistant is starting');
});

it('shows lights and only the switches that are plugs or lamps', async () => {
  await using lab = await open(family());
  const { light } = await lab.plugin.collect('home');
  expect(ids(light)).toEqual(['light.sofa', 'switch.washer', 'light.house']);
  expect(light).toMatchObject([
    { name: 'Sofa lamp', room: 'Living room', on: true, level: 50, color: '#ff8800', icon: 'sofa', type: 'light' },
    { type: 'plug', on: true, room: 'Hall' },
    { type: 'group', on: false, level: 0 },
  ]);
  expect(light![0]).not.toHaveProperty('temperature');
});

it('shows what people look at from sensors', async () => {
  await using lab = await open(family());
  const { sensor, issue } = await lab.plugin.collect('home');
  expect(ids(sensor)?.toSorted()).toEqual([
    'alarm_control_panel.house',
    'binary_sensor.front_door',
    'binary_sensor.hall_motion',
    'climate.thermostat',
    'cover.garage',
    'lock.front_door',
    'sensor.remote_battery',
    'sensor.sofa_humidity',
    'sensor.sofa_temperature',
  ]);
  expect(sensor![0]).toMatchObject({ id: 'sensor.sofa_temperature', value: 21.4, battery: 14, room: 'Living room' });
  expect(named(sensor, 'sensor.sofa_humidity')).not.toHaveProperty('battery');
  expect(named(sensor, 'climate.thermostat')).toMatchObject({ type: 'temperature', value: 20.5, unit: '°C' });
  expect(named(sensor, 'sensor.remote_battery')).toMatchObject({ name: 'Hall remote', type: 'other', battery: 80 });
  expect(named(sensor, 'binary_sensor.front_door')).toMatchObject({ type: 'door', active: true });
  expect(named(sensor, 'lock.front_door')).toMatchObject({ type: 'lock', active: false });
  expect(named(sensor, 'cover.garage')).toMatchObject({ type: 'door', active: false });
  expect(named(sensor, 'binary_sensor.hall_motion')).toMatchObject({ state: 'offline' });
  expect(issue).toMatchObject([
    {
      id: 'repair/demo/old',
      name: 'Lamp uses an old option',
      why: 'Remove old from Lamp. See the page.',
      level: 'look',
    },
    { id: 'alarm/alarm_control_panel.house', level: 'bad' },
    { id: 'battery/binary_sensor.front_door_battery', name: 'Battery of Front door', level: 'look' },
  ]);
});

it('does not take the inside of a dishwasher for the temperature of the room', async () => {
  const world = family();
  world.devices.push(device('washer', 'Dishwasher', 'living_room'));
  const inside = { di: 'washer', en: 'Inner temperature' };
  put(world, 'switch.dishwasher', 'on', { friendly_name: 'Dishwasher Power' }, { di: 'washer', en: 'Power' });
  put(world, 'sensor.dishwasher_power', '4', { device_class: 'power', unit_of_measurement: 'W' }, { di: 'washer' });
  put(
    world,
    'sensor.a_dishwasher',
    '40',
    { friendly_name: 'Dishwasher Inner temperature', device_class: 'temperature', unit_of_measurement: '°C' },
    inside,
  );
  await using lab = await open(world);
  const { sensor, light } = await lab.plugin.collect('home');
  expect(named(light, 'switch.dishwasher')).toBeUndefined();
  const inner = named(sensor, 'sensor.a_dishwasher');
  expect(inner).toMatchObject({ name: 'Dishwasher', value: 40 });
  expect(inner).not.toHaveProperty('room');
});

it('shows scenes, cameras and automations', async () => {
  await using lab = await open(family());
  const { scene, camera, workflow } = await lab.plugin.collect('home');
  expect(scene).toMatchObject([
    { id: 'scene.evening', usedAt: Date.parse('2027-01-01T18:00:00Z') },
    { id: 'script.movie' },
  ]);
  expect(camera).toMatchObject([{ state: 'online', recording: true }]);
  expect(JSON.stringify(camera)).not.toContain('camera-token');
  expect(workflow).toMatchObject([
    { state: 'failed', problem: 'The boiler does not answer' },
    { state: 'succeeded', enabled: true, runs: [{ result: 'succeeded', took: 2000 }], cannot: ['enable'] },
    { state: 'scheduled', enabled: false, cannot: ['disable'] },
    { state: 'running' },
  ]);
});

it('reads power from the energy settings', async () => {
  await using lab = await open(family());
  const { powerMeter } = await lab.plugin.collect('home');
  expect(powerMeter).toMatchObject([
    { id: 'home', power: 900, energy: 3000, measures: 'total' },
    { id: 'sensor.washer_energy', name: 'Washer', power: 412.5, energy: 20, within: 'home' },
  ]);
});

it('leaves the total out when a part of it is not known', async () => {
  const world = family();
  world.prefs!.energy_sources.push({ type: 'solar', stat_energy_from: 'sensor.unknown' });
  await using lab = await open(world);
  const { powerMeter } = await lab.plugin.collect('home');
  expect(ids(powerMeter)).toEqual(['sensor.washer_energy']);
});

it('shows printers', async () => {
  await using lab = await open(family());
  const { printer } = await lab.plugin.collect('home');
  expect(printer).toMatchObject([
    {
      name: 'Office printer',
      type: 'paper',
      state: 'failed',
      problem: 'Out of paper',
      supplies: [
        { name: 'Black', left: 35 },
        { name: 'Cyan', left: 80 },
      ],
    },
    { name: 'Workshop printer', type: 'threeD', state: 'running', progress: 42, job: 'hook.gcode' },
  ]);
});

it('shows updates with their notes', async () => {
  await using lab = await open(family());
  const { update } = await lab.plugin.collect('home');
  expect(update).toMatchObject([
    { id: 'update.core', name: 'Home Assistant Core', type: 'platform', size: 'patch', needs: ['restart'] },
    { id: 'update.lamp', name: 'Sofa lamp', type: 'firmware', size: 'minor', notes: '## Better colors' },
    { id: 'update.plug', cannot: ['updates'] },
  ]);
});

const version = (installed_version: string, in_progress = false) => ({
  state: installed_version === '1.3.0' ? 'off' : 'on',
  attributes: { installed_version, latest_version: '1.3.0', in_progress, update_percentage: in_progress ? 40 : null },
});

it('installs an update without asking for a backup', async () => {
  await using lab = await open(family(), {
    'GET /api/states/update.lamp': series(version('1.2.0'), version('1.2.0', true), reply(502), version('1.3.0')),
  });
  await lab.plugin.call('updates.install', { update: { kind: 'update', id: 'update.lamp', name: 'Sofa lamp' } });
  expect(lab.services()).toEqual([['update', 'install', {}, { entity_id: 'update.lamp' }]]);
}, 30_000);

it('says why an update failed', async () => {
  const world = family();
  world.refuse.call_service = { code: 'home_assistant_error', message: 'The lamp does not answer' };
  await using lab = await open(world, { 'GET /api/states/update.lamp': version('1.2.0') });
  await expect(
    lab.plugin.call('updates.install', { update: { kind: 'update', id: 'update.lamp', name: 'Sofa lamp' } }),
  ).rejects.toThrow('The lamp does not answer');
});

it('sends every action', async () => {
  await using lab = await open(family());
  await lab.plugin.collect('home');
  await lab.plugin.act('set', 'light.sofa', { on: true, level: 40, temperature: 2700 });
  await lab.plugin.act('set', 'switch.washer', { on: false });
  await lab.plugin.act('run', 'scene:scene.evening');
  await lab.plugin.act('run', 'scene:script.movie');
  await lab.plugin.act('run', 'workflow:automation.lights');
  await lab.plugin.act('enable', 'workflow:automation.vacation');
  await lab.plugin.act('disable', 'workflow:automation.lights');
  expect(lab.services()).toEqual([
    ['light', 'turn_on', { brightness_pct: 40, color_temp_kelvin: 2700 }, { entity_id: 'light.sofa' }],
    ['switch', 'turn_off', {}, { entity_id: 'switch.washer' }],
    ['scene', 'turn_on', {}, { entity_id: 'scene.evening' }],
    ['script', 'turn_on', {}, { entity_id: 'script.movie' }],
    ['automation', 'trigger', {}, { entity_id: 'automation.lights' }],
    ['automation', 'turn_on', {}, { entity_id: 'automation.vacation' }],
    ['automation', 'turn_off', {}, { entity_id: 'automation.lights' }],
  ]);
});

it('turns a wish for a light into a request', () => {
  expect(requestFor('light.a', { level: 0 })).toEqual(['turn_off', {}]);
  expect(requestFor('light.a', { color: '#ff8800', temperature: 3000 })).toEqual([
    'turn_on',
    { rgb_color: [255, 136, 0] },
  ]);
  expect(() => requestFor('light.a', { color: 'orange' })).toThrow('Write the color as');
});

it('shows and controls add-ons when there is a supervisor', async () => {
  const world = { ...empty(), components: ['hassio'] };
  world.addons = [
    { slug: 'core_ssh', name: 'Terminal', description: 'Shell', state: 'started', version: '9.1.0' },
    { slug: 'core_mosquitto', name: 'Mosquitto', state: 'stopped', version: '6.5.0' },
    { slug: 'broken', name: 'Broken', state: 'error', version: '1.0.0' },
  ];
  await using lab = await open(world);
  const { app } = await lab.plugin.collect('addons');
  expect(app).toMatchObject([
    {
      id: 'core_ssh',
      state: 'running',
      cannot: ['start'],
      link: 'http://192.0.2.10:8123/config/app/core_ssh/info',
    },
    { state: 'stopped', cannot: ['stop', 'restart'] },
    { state: 'down' },
  ]);
  for (const change of ['start', 'stop', 'restart'])
    await lab.plugin.act(change, change === 'start' ? 'core_mosquitto' : 'core_ssh');
  expect(
    lab.calls
      .filter(({ type, method }) => type === 'supervisor/api' && method === 'post')
      .map(({ endpoint }) => endpoint),
  ).toEqual(['/addons/core_mosquitto/start', '/addons/core_ssh/stop', '/addons/core_ssh/restart']);
});

it('works for a user who is not an administrator', async () => {
  await using lab = await open({ ...family(), admin: false });
  expect(await lab.plugin.test()).toMatchObject({ cannot: ['updates'] });
  const { workflow } = await lab.plugin.collect('home');
  expect(workflow![0]).toMatchObject({ state: 'succeeded', runs: [] });
});

it('makes a short list of a home with 3,000 entities', async () => {
  const world = large();
  expect(world.entities.length).toBeGreaterThan(3000);
  await using lab = await open(world);
  const { light, sensor } = await lab.plugin.collect('home');
  expect([light!.length, sensor!.length]).toEqual([63, 50]);
});

it('applies the short changes of Home Assistant', () => {
  const state = { s: 'on', a: { brightness: 10, color_mode: 'hs' }, lc: 1 };
  expect(changed(state, { '+': { s: 'off', lc: 2 }, '-': { a: ['brightness'] } })).toEqual({
    s: 'off',
    a: { color_mode: 'hs' },
    lc: 2,
    lu: 2,
  });
});

it('leaves out what is gone for good, and shows what comes back as offline', async () => {
  const world = family();
  await using lab = await open(world);
  await lab.plugin.collect('home');
  world.states['light.sofa'] = { s: 'unavailable', a: { friendly_name: 'Sofa lamp', restored: true }, lc: 2 };
  const { light } = await lab.plugin.collect('home');
  expect(named(light, 'light.sofa')).toMatchObject({ state: 'offline', on: false });
  expect(named(light, 'light.old')).toBeUndefined();
});
