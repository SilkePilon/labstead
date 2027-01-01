import { app, definePlugin, light, sensor, update } from '@labstead/sdk';
import { collectAccessories, setLight } from './src/accessories.ts';
import { collectBridges, collectUpdates, install, power } from './src/bridges.ts';
import { fields, signIn } from './src/options.ts';

export default definePlugin({
  id: 'homebridge',
  name: 'Homebridge',
  what: 'Bridges, accessories and plugin updates',
  about: 'Shows Homebridge with its child bridges, lights and sensors, restarts them and updates plugins.',
  group: 'Home',
  popular: 40,
  logo: 'homebridge',
  provides: { app, light, sensor, update },
  finds: {
    images: ['homebridge/homebridge', 'ghcr.io/homebridge/homebridge', 'oznu/homebridge'],
    charts: ['homebridge'],
    port: 8581,
    probe: { path: '/api/auth/settings', contains: 'homebridgeVersion' },
  },
  connect: {
    fields,
    session: signIn,
    guide: {
      get: 'Create user',
      steps: [
        'Open *User Accounts* in the menu of Homebridge',
        'Add a user for this site, without two-factor authentication',
        'Choose *Administrator* to restart bridges and install updates',
      ],
      access: 'Accessories, or everything',
      open: { label: 'Open accounts', path: '/users' },
      docs: 'https://github.com/homebridge/homebridge-config-ui-x/wiki',
    },
    test: async (lab) => {
      const { env } = await lab.get<{
        env: { homebridgeVersion: string; instanceId?: string; homebridgeInstanceName: string };
      }>('/api/auth/settings');
      await lab.get('/api/auth/check');
      return { name: env.homebridgeInstanceName, version: env.homebridgeVersion, same: env.instanceId };
    },
  },
  collect: {
    bridges: { every: '1m', gives: ['app'], run: async (lab) => ({ app: await collectBridges(lab) }) },
    accessories: { every: '15s', gives: ['light', 'sensor'], run: collectAccessories },
    updates: { every: '6h', gives: ['update'], run: async (lab) => ({ update: await collectUpdates(lab) }) },
  },
  actions: {
    set: { on: 'light', run: (lab, { item, input }) => setLight(lab, item.id, input) },
    start: { on: 'app', run: (lab, { item }) => power(lab, item.id, 'start') },
    stop: { on: 'app', run: (lab, { item }) => power(lab, item.id, 'stop') },
    restart: { on: 'app', run: (lab, { item }) => power(lab, item.id, 'restart') },
  },
  updates: { on: ['update'], install: (lab, { update: item }) => install(lab, item.id) },
});
