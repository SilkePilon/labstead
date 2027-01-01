import { definePlugin, device, duration, issue, sensor, update } from '@labstead/sdk';
import { install, join, restart } from './src/act.ts';
import { hold, use } from './src/bridge.ts';
import { itemsOf } from './src/items.ts';
import { type BridgeLab, fields, pageAt } from './src/options.ts';

const SETTLE = 2000;
const JOIN = 2 * 60_000;

const read = (lab: BridgeLab) => use(lab, (bridge) => itemsOf(bridge, (path) => pageAt(lab, path)));

export default definePlugin({
  id: 'zigbee2mqtt',
  name: 'Zigbee2MQTT',
  what: 'Zigbee sensors, batteries and firmware',
  about: 'Shows Zigbee devices with their sensors and batteries, lets new ones join and installs firmware.',
  group: 'Home',
  popular: 49,
  logo: 'zigbee2mqtt',
  provides: { device, sensor, update, issue },
  finds: {
    images: ['koenkk/zigbee2mqtt', 'ghcr.io/koenkk/zigbee2mqtt'],
    charts: ['zigbee2mqtt'],
    port: 8080,
    probe: { path: '/', contains: 'Zigbee2MQTT' },
    unlock: [{ field: 'token', file: '/app/data/configuration.yaml', pattern: 'auth_token:\\s*[\'"]?([^\\s\'"]+)' }],
  },
  connect: {
    fields,
    query: { token: '{token}' },
    guide: {
      get: 'Find token',
      steps: [
        'Open the file *configuration.yaml* of Zigbee2MQTT',
        'Copy the value of *auth_token* under *frontend*',
        'Leave the token empty when there is no *auth_token*',
      ],
      access: 'Everything',
      wide: true,
      why: 'Zigbee2MQTT has one token for everything',
      docs: 'https://www.zigbee2mqtt.io/guide/configuration/frontend.html',
    },
    test: (lab) =>
      use(lab, ({ info }) => ({
        name: 'Zigbee2MQTT',
        version: info!.version.replace(/-.*$/, ''),
        same: info!.coordinator?.ieee_address,
      })),
  },
  watch: (lab) =>
    hold(lab, (bridge) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      bridge.onChange = () => {
        timer ??= setTimeout(() => {
          timer = undefined;
          if (bridge.open) lab.publish({ ...itemsOf(bridge, (path) => pageAt(lab, path)) });
        }, SETTLE);
      };
      bridge.onChange('');
      void bridge.ended.finally(() => clearTimeout(timer));
    }),
  collect: {
    devices: {
      every: '5m',
      gives: ['device', 'sensor', 'update', 'issue'],
      run: async (lab) => ({ ...(await read(lab)) }),
    },
  },
  actions: {
    join: {
      name: 'Allow joining',
      icon: 'plus',
      permission: 'devices',
      what: 'New Zigbee devices can join for a few minutes.',
      input: { time: duration({ default: JOIN, label: 'Time', min: 10_000, max: 254_000 }) },
      busy: 'Opening…',
      done: 'Devices can join',
      run: (lab, { input }) => join(lab, (input.time ?? JOIN) / 1000),
    },
    stopJoin: {
      name: 'Stop joining',
      icon: 'stop',
      permission: 'devices',
      busy: 'Closing…',
      done: 'Joining stopped',
      run: (lab) => join(lab, 0),
    },
    restartBridge: {
      name: 'Restart Zigbee2MQTT',
      icon: 'restart',
      permission: 'restart',
      confirm: 'Restart Zigbee2MQTT?',
      busy: 'Restarting…',
      done: 'Restarted',
      run: restart,
    },
  },
  updates: { on: ['update'], install: (lab, { update: item }) => install(lab, item) },
});
