import {
  app,
  camera,
  definePlugin,
  issue,
  light,
  powerMeter,
  printer,
  scene,
  sensor,
  update,
  workflow,
} from '@labstead/sdk';
import { collectAddons, power } from './src/addons.ts';
import { collectHome, watch } from './src/follow.ts';
import { setLight } from './src/lights.ts';
import { fields } from './src/options.ts';
import { use } from './src/session.ts';
import { install } from './src/updates.ts';

const serviceFor = (id: string, service: string): [string, string, string] => [
  id.slice(0, id.indexOf('.')),
  service,
  id,
];

export default definePlugin({
  id: 'home-assistant',
  name: 'Home Assistant',
  what: 'Lights, sensors, scenes and updates',
  about:
    'Shows lights, sensors, scenes, automations, power and updates of Home Assistant, switches lights and starts scenes.',
  group: 'Home',
  popular: 80,
  logo: 'home-assistant',
  provides: { light, scene, sensor, camera, powerMeter, printer, workflow, issue, update, app },
  finds: [
    {
      images: [
        'ghcr.io/home-assistant/home-assistant',
        'homeassistant/home-assistant',
        'ghcr.io/home-assistant/*-homeassistant',
        'linuxserver/homeassistant',
      ],
      charts: ['home-assistant'],
      port: 8123,
      probe: { path: '/manifest.json', contains: '"Home Assistant"' },
    },
    { mdns: ['_home-assistant._tcp'], port: 8123, probe: { path: '/manifest.json', contains: '"Home Assistant"' } },
  ],
  connect: {
    fields,
    headers: { Authorization: 'Bearer {token}' },
    guide: {
      get: 'Create access token',
      steps: [
        'Select the user name at the bottom left to open the profile',
        'Open *Security* and go to *Long-lived access tokens*',
        'Select *Create token* and enter a name',
        'Copy the token. It is only shown once',
      ],
      access: 'Everything the user may do',
      wide: true,
      why: 'Home Assistant has no read-only tokens. Updates and add-ons need an administrator',
      open: { label: 'Open security', path: '/profile/security' },
      docs: 'https://www.home-assistant.io/docs/authentication/#your-account-profile',
    },
    test: (lab) =>
      use(lab, async (session) => {
        const { version, location_name } = await session.call<{ version: string; location_name: string }>('get_config');
        const { id, is_admin } = await session.call<{ id: string; is_admin: boolean }>('auth/current_user');
        return {
          name: location_name || 'Home Assistant',
          version,
          same: id,
          ...(is_admin ? {} : { about: 'Without updates and add-ons', cannot: ['updates'] }),
        };
      }),
  },
  watch,
  collect: {
    home: {
      every: '10m',
      gives: ['light', 'scene', 'sensor', 'camera', 'powerMeter', 'printer', 'workflow', 'issue', 'update'],
      run: async (lab) => ({ ...(await collectHome(lab)) }),
    },
    addons: { every: '1m', gives: ['app'], run: async (lab) => ({ app: await collectAddons(lab) }) },
  },
  actions: {
    set: {
      on: 'light',
      run: (lab, { item, input }) => use(lab, (session) => setLight(session, item.id, input)),
    },
    run: {
      on: ['scene', 'workflow'],
      run: async (lab, { item }) => {
        const service = item.kind === 'workflow' ? 'trigger' : 'turn_on';
        await use(lab, (session) => session.service(...serviceFor(item.id, service)));
      },
    },
    enable: {
      on: 'workflow',
      run: async (lab, { item }) => {
        await use(lab, (session) => session.service(...serviceFor(item.id, 'turn_on')));
      },
    },
    disable: {
      on: 'workflow',
      run: async (lab, { item }) => {
        await use(lab, (session) => session.service(...serviceFor(item.id, 'turn_off')));
      },
    },
    start: { on: 'app', timeout: '6m', run: (lab, { item }) => power(lab, item.id, 'start') },
    stop: { on: 'app', timeout: '6m', run: (lab, { item }) => power(lab, item.id, 'stop') },
    restart: { on: 'app', timeout: '6m', run: (lab, { item }) => power(lab, item.id, 'restart') },
  },
  updates: { on: ['update'], install: (lab, { update: item }) => install(lab, item) },
});
