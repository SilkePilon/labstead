import { talk } from '@labstead/kit/test';
import type { Addon, Area, Device, EnergyPrefs, Entity, Repair, State, Trace } from '../src/shapes.ts';

export const START = 1_798_700_000;

export interface World {
  version: string;
  running: string;
  admin: boolean;
  locked: boolean;
  components: string[];
  states: Record<string, State>;
  entities: Entity[];
  devices: Device[];
  areas: Area[];
  prefs?: EnergyPrefs;
  repairs: Repair[];
  words: Record<string, string>;
  traces: Trace[];
  addons: Addon[];
  notes: Record<string, string>;
  refuse: Record<string, { code: string; message: string }>;
}

export const device = (
  id: string,
  name: string,
  area_id: string | null = null,
  more: Partial<Device> = {},
): Device => ({
  id,
  name,
  name_by_user: null,
  area_id,
  entry_type: null,
  disabled_by: null,
  ...more,
});
export const area = (name: string, more: Partial<Area> = {}): Area => ({
  area_id: name.toLowerCase().replaceAll(' ', '_'),
  name,
  ...more,
});

export function empty(): World {
  return {
    version: '2026.12.4',
    running: 'RUNNING',
    admin: true,
    locked: false,
    components: ['automation', 'light'],
    states: {},
    entities: [],
    devices: [],
    areas: [],
    repairs: [],
    words: {},
    traces: [],
    addons: [],
    notes: {},
    refuse: {},
  };
}

export function put(
  world: World,
  id: string,
  state: string,
  attributes: State['a'] = {},
  entity: Partial<Entity> | null = {},
): void {
  world.states[id] = { s: state, a: attributes, lc: START };
  if (entity) world.entities.push({ ei: id, pl: 'zha', ...entity });
}

interface Asked {
  id: number;
  type: string;
  [name: string]: unknown;
}

export function serve(world: World) {
  const calls: Asked[] = [];
  const admin = (value: unknown) =>
    world.admin ? { result: value } : { error: { code: 'unauthorized', message: 'Unauthorized' } };
  const answer = (asked: Asked): { result?: unknown; error?: { code: string; message: string } } => {
    const refused = world.refuse[asked.type];
    if (refused) return { error: refused };
    switch (asked.type) {
      case 'get_config':
        return {
          result: {
            version: world.version,
            state: world.running,
            location_name: 'Home',
            components: world.components,
            unit_system: { temperature: '°C' },
          },
        };
      case 'auth/current_user':
        return { result: { id: 'user-1', name: 'Alex', is_admin: world.admin } };
      case 'config/entity_registry/list_for_display':
        return { result: { entity_categories: { 0: 'config', 1: 'diagnostic' }, entities: world.entities } };
      case 'config/device_registry/list':
        return { result: world.devices };
      case 'config/area_registry/list':
        return { result: world.areas };
      case 'energy/get_prefs':
        return world.prefs ? { result: world.prefs } : { error: { code: 'not_found', message: 'No prefs' } };
      case 'repairs/list_issues':
        return { result: { issues: world.repairs } };
      case 'frontend/get_translations':
        return { result: { resources: world.words } };
      case 'trace/list':
        return admin(world.traces.filter(({ item_id }) => !asked.item_id || asked.item_id === item_id));
      case 'update/release_notes':
        return { result: { release_notes: world.notes[String(asked.entity_id)] ?? null, messages: [] } };
      case 'supervisor/api':
        return admin(asked.method === 'get' ? { addons: world.addons } : {});
      default:
        return { result: null };
    }
  };
  const server = talk((text) => {
    const asked = JSON.parse(text) as Asked;
    if (asked.type === 'auth')
      return [
        JSON.stringify({ type: 'auth_required', ha_version: world.version }),
        JSON.stringify(
          world.locked
            ? { type: 'auth_invalid', message: 'Invalid access token or password' }
            : { type: 'auth_ok', ha_version: world.version },
        ),
      ];
    calls.push(asked);
    const { id, type } = asked;
    if (type === 'subscribe_entities') {
      const ids = asked.entity_ids as string[] | undefined;
      const states = ids ? Object.fromEntries(ids.map((one) => [one, world.states[one]])) : world.states;
      return [
        JSON.stringify({ id, type: 'result', success: true, result: null }),
        JSON.stringify({ id, type: 'event', event: { a: states } }),
      ];
    }
    const { result, error } = answer(asked);
    return [JSON.stringify({ id, type: 'result', success: !error, ...(error ? { error } : { result }) })];
  });
  return { answers: { 'GET /api/websocket': server }, calls };
}

export function family(): World {
  const world = empty();
  world.areas = [area('Living room', { temperature_entity_id: 'sensor.sofa_temperature' }), area('Hall')];
  world.devices = [
    device('lamp', 'Sofa lamp', 'living_room'),
    device('plug', 'Washer plug', 'hall'),
    device('climate', 'Sofa sensor', 'living_room'),
    device('thermostat', 'Thermostat', 'living_room'),
    device('button', 'Remote', 'hall', { name_by_user: 'Hall remote' }),
    device('door', 'Front door', 'hall'),
    device('phone', 'Phone of Alex'),
    device('weather', 'Weather', null, { entry_type: 'service' }),
    device('printer', 'Office printer'),
    device('printer3d', 'Workshop printer'),
    device('meter', 'Smart meter'),
  ];
  const on = (id: string, more: Partial<Entity> = {}) => ({ di: id, ...more });
  put(
    world,
    'light.sofa',
    'on',
    {
      friendly_name: 'Sofa lamp',
      icon: 'mdi:sofa',
      supported_color_modes: ['color_temp', 'hs'],
      color_mode: 'hs',
      brightness: 128,
      rgb_color: [255, 136, 0],
      color_temp_kelvin: null,
    },
    on('lamp'),
  );
  put(world, 'switch.sofa_night_mode', 'on', { friendly_name: 'Sofa lamp Night mode' }, on('lamp', { ec: 0, en: 'x' }));
  put(
    world,
    'light.house',
    'off',
    { friendly_name: 'House', entity_id: ['light.sofa'], supported_color_modes: ['brightness'] },
    { pl: 'group' },
  );
  put(world, 'light.old', 'unavailable', { friendly_name: 'Old', restored: true });
  put(world, 'light.hidden', 'on', { friendly_name: 'Hidden' }, { hb: true });
  put(world, 'switch.washer', 'on', { friendly_name: 'Washer plug' }, on('plug'));
  put(
    world,
    'switch.washer_child_lock',
    'off',
    { friendly_name: 'Washer plug Child lock' },
    on('plug', { en: 'Child lock' }),
  );
  put(
    world,
    'sensor.washer_power',
    '412.5',
    { friendly_name: 'Washer plug Power', device_class: 'power', unit_of_measurement: 'W' },
    on('plug', { en: 'Power' }),
  );
  put(
    world,
    'sensor.washer_energy',
    '20',
    { friendly_name: 'Washer plug Energy', device_class: 'energy', unit_of_measurement: 'kWh' },
    on('plug', { en: 'Energy' }),
  );
  put(
    world,
    'sensor.sofa_temperature',
    '21.4',
    { friendly_name: 'Sofa sensor Temperature', device_class: 'temperature', unit_of_measurement: '°C' },
    on('climate', { en: 'Temperature' }),
  );
  put(
    world,
    'sensor.sofa_humidity',
    '47',
    { friendly_name: 'Sofa sensor Humidity', device_class: 'humidity', unit_of_measurement: '%' },
    on('climate', { en: 'Humidity' }),
  );
  put(
    world,
    'sensor.sofa_battery',
    '14',
    { friendly_name: 'Sofa sensor Battery', device_class: 'battery', unit_of_measurement: '%' },
    on('climate', { ec: 1, en: 'Battery' }),
  );
  put(
    world,
    'climate.thermostat',
    'heat',
    { friendly_name: 'Thermostat', current_temperature: 20.5, temperature: 21 },
    on('thermostat'),
  );
  put(
    world,
    'sensor.remote_battery',
    '80',
    { friendly_name: 'Remote Battery', device_class: 'battery', unit_of_measurement: '%' },
    on('button', { ec: 1, en: 'Battery' }),
  );
  put(world, 'binary_sensor.front_door', 'on', { friendly_name: 'Front door', device_class: 'door' }, on('door'));
  put(
    world,
    'binary_sensor.front_door_battery',
    'on',
    { friendly_name: 'Front door Battery', device_class: 'battery' },
    on('door', { ec: 1, en: 'Battery' }),
  );
  put(world, 'lock.front_door', 'locked', { friendly_name: 'Front door lock' });
  put(world, 'alarm_control_panel.house', 'triggered', { friendly_name: 'House alarm' });
  put(world, 'cover.garage', 'closed', { friendly_name: 'Garage', device_class: 'garage' });
  put(world, 'binary_sensor.hall_motion', 'unavailable', { friendly_name: 'Hall motion', device_class: 'motion' });
  put(
    world,
    'sensor.phone_battery',
    '5',
    { friendly_name: 'Phone Battery', device_class: 'battery', unit_of_measurement: '%' },
    on('phone', { pl: 'mobile_app' }),
  );
  put(
    world,
    'sensor.outside',
    '8',
    { friendly_name: 'Weather Temperature', device_class: 'temperature', unit_of_measurement: '°C' },
    on('weather', { pl: 'met' }),
  );
  put(world, 'camera.garden', 'recording', { friendly_name: 'Garden', access_token: 'camera-token' });
  put(
    world,
    'scene.evening',
    '2027-01-01T18:00:00+00:00',
    { friendly_name: 'Evening', id: '11' },
    { pl: 'homeassistant' },
  );
  put(world, 'scene.bridge_unused', 'unknown', { friendly_name: 'Unused' }, { pl: 'hue' });
  put(world, 'script.movie', 'off', { friendly_name: 'Movie', last_triggered: null }, { pl: 'script' });
  const automation = (id: string, name: string, more: State['a'] = {}, state = 'on') =>
    put(
      world,
      `automation.${name.toLowerCase()}`,
      state,
      { friendly_name: name, id, last_triggered: '2027-01-01T07:00:00+00:00', current: 0, ...more },
      { pl: 'automation' },
    );
  automation('1', 'Lights');
  automation('2', 'Heating');
  automation('3', 'Vacation', { last_triggered: null }, 'off');
  automation('4', 'Watering', { current: 1 });
  const trace = (item_id: string, script_execution: string, error?: string): Trace => ({
    run_id: `${item_id}-run`,
    item_id,
    state: 'stopped',
    script_execution,
    timestamp: { start: '2027-01-01T07:00:00+00:00', finish: '2027-01-01T07:00:02+00:00' },
    ...(error ? { error } : {}),
  });
  world.traces = [trace('1', 'finished'), trace('2', 'error', 'The boiler does not answer')];
  put(
    world,
    'update.core',
    'on',
    {
      friendly_name: 'Home Assistant Core Update',
      title: 'Home Assistant Core',
      installed_version: '2026.12.3',
      latest_version: '2026.12.4',
      release_url: 'https://www.home-assistant.io/latest-release-notes/',
      supported_features: 15,
    },
    { pl: 'hassio', ec: 0 },
  );
  put(
    world,
    'update.lamp',
    'on',
    {
      friendly_name: 'Sofa lamp Firmware',
      device_class: 'firmware',
      installed_version: '1.2.0',
      latest_version: '1.3.0',
      supported_features: 17,
    },
    on('lamp', { ec: 0 }),
  );
  put(
    world,
    'update.plug',
    'on',
    { friendly_name: 'Washer plug Firmware', device_class: 'firmware', installed_version: '1', latest_version: '2' },
    on('plug', { ec: 0 }),
  );
  put(world, 'update.door', 'off', { installed_version: '1', latest_version: '1' }, on('door', { ec: 0 }));
  world.notes = { 'update.lamp': '## Better colors' };
  world.repairs = [
    {
      domain: 'demo',
      issue_domain: null,
      issue_id: 'old',
      severity: 'warning',
      created: '2027-01-01T06:00:00+00:00',
      ignored: false,
      translation_key: 'old_thing',
      translation_placeholders: { name: 'Lamp' },
    },
    {
      domain: 'demo',
      issue_domain: null,
      issue_id: 'done',
      severity: 'error',
      created: '2027-01-01T06:00:00+00:00',
      ignored: true,
      translation_key: null,
      translation_placeholders: null,
    },
  ];
  world.words = {
    'component.demo.issues.old_thing.title': '{name} uses an old option',
    'component.demo.issues.old_thing.description':
      'Remove `old` from **{name}**. See [the page](https://example.com).\n\nMore.',
  };
  const ipp = (key: string, state: string, more: State['a'] = {}, own?: string) =>
    put(
      world,
      `sensor.office_${key}_${own ?? ''}`.toLowerCase(),
      state,
      more,
      on('printer', { pl: 'ipp', tk: key, en: own }),
    );
  ipp('printer', 'stopped', { state_message: 'Out of paper' });
  ipp('marker', '35', { unit_of_measurement: '%' }, 'Black');
  ipp('marker', '80', { unit_of_measurement: '%' }, 'Cyan');
  const prusa = (key: string, state: string, more: State['a'] = {}) =>
    put(world, `sensor.workshop_${key}`, state, more, on('printer3d', { pl: 'prusalink', tk: key }));
  prusa('printer_state', 'printing');
  prusa('progress', '42', { unit_of_measurement: '%' });
  prusa('filename', 'hook.gcode');
  prusa('nozzle_temperature', '215', { device_class: 'temperature', unit_of_measurement: '°C' });
  const meter = (name: string, state: string, device_class: string, unit_of_measurement: string) =>
    put(
      world,
      `sensor.meter_${name.toLowerCase().replaceAll(' ', '_')}`,
      state,
      { friendly_name: `Smart meter ${name}`, device_class, unit_of_measurement },
      on('meter', { pl: 'dsmr', en: name }),
    );
  meter('Power consumption', '0.9', 'power', 'kW');
  meter('Power production', '0', 'power', 'kW');
  meter('Power consumption phase L1', '0.9', 'power', 'kW');
  meter('Energy low', '1000', 'energy', 'kWh');
  meter('Energy normal', '2', 'energy', 'MWh');
  world.prefs = {
    energy_sources: [
      {
        type: 'grid',
        flow_from: [
          { stat_energy_from: 'sensor.meter_energy_low' },
          { stat_energy_from: 'sensor.meter_energy_normal' },
        ],
        flow_to: [],
      },
    ],
    device_consumption: [{ stat_consumption: 'sensor.washer_energy', name: 'Washer' }],
  };
  return world;
}

export function large(): World {
  const world = empty();
  for (let index = 0; index < 250; index++) {
    const id = `thing_${index}`;
    const room = `room_${index % 20}`;
    if (index < 20) world.areas.push({ area_id: room, name: `Room ${index}` });
    world.devices.push(device(id, `Thing ${index}`, room));
    const add = (domain: string, name: string, state: string, a: State['a'], more: Partial<Entity> = {}) =>
      put(
        world,
        `${domain}.${id}_${name}`,
        state,
        { friendly_name: `Thing ${index} ${name}`, ...a },
        { di: id, en: name, ...more },
      );
    if (index % 4 === 0) add('light', 'light', 'on', { supported_color_modes: ['brightness'], brightness: 200 });
    if (index % 5 === 0)
      add('sensor', 'temperature', '20.5', { device_class: 'temperature', unit_of_measurement: '°C' });
    for (let extra = 0; extra < 6; extra++)
      add('sensor', `signal_${extra}`, String(extra), { state_class: 'measurement' }, { ec: 1 });
    for (let extra = 0; extra < 5; extra++)
      add('number', `option_${extra}`, String(extra), { min: 0, max: 100 }, { ec: 0 });
    add('switch', 'boost', 'off', {});
  }
  return world;
}
