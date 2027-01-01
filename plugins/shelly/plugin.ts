import { definePlugin, device, light, powerMeter, sensor, update } from '@labstead/sdk';
import { collectDevices, identify, install, setLight } from './src/devices.ts';
import { fields, placesOf } from './src/options.ts';

export default definePlugin({
  id: 'shelly',
  name: 'Shelly',
  what: 'Switches, lights and power',
  about: 'Shows and switches Shelly devices in the home network, with their power use, sensors and firmware.',
  group: 'Home',
  popular: 48,
  logo: 'shelly',
  provides: { device, light, powerMeter, sensor, update },
  reach: ['local'],
  finds: { port: 80, probe: { path: '/shelly', contains: '"mac"' } },
  connect: {
    fields,
    guide: {
      get: 'Find password',
      steps: [
        'Open the address of the device in a browser',
        'Look under *Settings*, *Authentication*, or *Restrict login* on old devices',
        'Leave the password empty when it is turned off',
      ],
      access: 'Everything',
      wide: true,
      why: 'A Shelly has one password for everything',
      docs: 'https://shelly-api-docs.shelly.cloud/gen2/General/Authentication',
    },
    test: async (lab) => {
      const places = placesOf(lab);
      const { name, version, id } = await identify(lab, places[0]!);
      return places.length > 1
        ? { name: 'Shelly', about: `${places.length} devices`, same: id }
        : { name, version, same: id };
    },
  },
  collect: {
    devices: {
      every: '15s',
      gives: ['device', 'light', 'powerMeter', 'sensor', 'update'],
      run: async (lab) => ({ ...(await collectDevices(lab)) }),
    },
  },
  actions: {
    set: { on: 'light', run: (lab, { item, input }) => setLight(lab, item.id, input) },
  },
  updates: { on: ['update'], install: (lab, { update: item }) => install(lab, item) },
});
