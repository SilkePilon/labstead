import { definePlugin, event, HostError, type Item, issue, ups } from '@labstead/sdk';
import { itemsOf } from '../_ups/items.ts';
import { fields, type PeanutLab, readDevices, readUpses, runCommand } from './src/devices.ts';

async function command(lab: PeanutLab, item: Item<typeof ups>, which: 'testCommand' | 'muteCommand') {
  const name = (await readUpses(lab)).find(({ id }) => id === item.id)?.[which];
  if (!name) throw new HostError('input', 'This UPS does not support that command');
  await runCommand(lab, item.id, name);
  lab.refresh('status');
}

export default definePlugin({
  id: 'peanut',
  name: 'PeaNUT',
  what: 'Battery, load and power outages',
  about: 'Shows every UPS that PeaNUT knows with its charge, load, time left and outages, and tests the battery.',
  group: 'Machines',
  popular: 58,
  logo: 'peanut',
  provides: { ups, issue, event },
  finds: {
    images: ['brandawg93/peanut'],
    port: 8080,
    probe: { path: '/login', contains: '<title>PeaNUT' },
    unlock: [
      { field: 'user', env: 'WEB_USERNAME' },
      { field: 'password', env: 'WEB_PASSWORD' },
    ],
  },
  connect: {
    fields,
    basic: { user: '{user}', password: '{password}' },
    guide: {
      get: 'Find password',
      steps: [
        'Use the name and password of the PeaNUT login page',
        'They can also stand in *WEB_USERNAME* and *WEB_PASSWORD* of the container',
        'Leave both empty when *AUTH_DISABLED* is *true*',
      ],
      access: 'Everything',
      wide: true,
      why: 'PeaNUT has one account for everything',
      docs: 'https://github.com/Brandawg93/PeaNUT#authentication',
    },
    test: async (lab) => {
      const { name, version } = await lab.get<{ name?: string; version?: string }>('/api/v1/info');
      if (name !== 'peanut') throw new HostError('answer', 'This is not PeaNUT');
      const { length } = await readDevices(lab);
      return { version, about: length === 1 ? '1 UPS' : `${length} UPSes` };
    },
  },
  collect: {
    status: { every: '15s', run: async (lab) => itemsOf(lab, await readUpses(lab), { controls: true }) },
  },
  actions: {
    test: { on: 'ups', run: (lab, { item }) => command(lab, item, 'testCommand') },
    mute: { on: 'ups', run: (lab, { item }) => command(lab, item, 'muteCommand') },
  },
});
