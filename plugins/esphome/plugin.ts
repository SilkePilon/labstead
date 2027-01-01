import { definePlugin, device, update } from '@labstead/sdk';
import { collectNodes, type Node } from './src/collect.ts';
import { install } from './src/install.ts';
import { fields } from './src/options.ts';

export default definePlugin({
  id: 'esphome',
  name: 'ESPHome',
  what: 'Devices and their firmware',
  about: 'Shows which ESPHome devices are online and which firmware is old, then builds and installs the new one.',
  group: 'Home',
  popular: 60,
  logo: 'esphome',
  provides: { device, update },
  finds: {
    images: ['ghcr.io/esphome/esphome', 'esphome/esphome'],
    charts: ['esphome'],
    port: 6052,
    probe: { path: '/', contains: 'ESPHome' },
  },
  connect: {
    fields,
    basic: { user: '{user}', password: '{password}' },
    guide: {
      get: 'Find password',
      steps: [
        'Look for *USERNAME* and *PASSWORD* in the variables of the container',
        'Or for *--username* and *--password* in its command',
        'Leave both fields empty when there is no password',
      ],
      access: 'Everything',
      wide: true,
      why: 'ESPHome has one password for everything',
      docs: 'https://esphome.io/guides/cli/#dashboard-command',
    },
    test: async (lab) => {
      const { configured } = await lab.get<{ configured: Node[] }>('/devices');
      const version = configured.find(({ current_version }) => current_version)?.current_version;
      return { name: 'ESPHome', ...(version ? { version } : {}), about: `${configured.length} devices` };
    },
  },
  collect: {
    nodes: { every: '1m', gives: ['device', 'update'], run: collectNodes },
  },
  updates: { on: ['update'], install: (lab, { update: item }) => install(lab, item) },
});
