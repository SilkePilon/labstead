import { definePlugin, event, issue, ups } from '@labstead/sdk';
import { command } from './src/act.ts';
import { readingOf, readStatus } from './src/apcupsd.ts';
import { collectUps } from './src/collect.ts';
import { testNut } from './src/nut.ts';
import { fields } from './src/options.ts';
import { findServer } from './src/server.ts';

export default definePlugin({
  id: 'ups',
  name: 'UPS',
  what: 'Battery, load and power outages',
  about:
    'Shows every UPS of a NUT or apcupsd server with its charge, load, time left and outages, and tests the battery.',
  group: 'Machines',
  popular: 45,
  logo: 'nut',
  provides: { ups, issue, event },
  reach: ['{address}:3493', '{address}:3551'],
  finds: { images: ['instantlinux/nut-upsd'], port: 3493 },
  connect: {
    via: 'none',
    fields,
    guide: {
      get: 'Create user',
      steps: [
        'A user is only needed for battery tests and muting the alarm',
        'Open */etc/nut/upsd.users* on the NUT server',
        'Add *[labstead]*, *password = …* and *instcmds = ALL*',
        'Run *upsd -c reload*',
      ],
      access: 'Commands of the UPS',
      docs: 'https://networkupstools.org/docs/man/upsd.users.html',
    },
    test: async (lab) => {
      const { type, place } = await findServer(lab);
      if (type === 'apcupsd') {
        const values = await readStatus(lab, place);
        return { name: readingOf(values).name, version: values.VERSION?.split(' ')[0], cannot: ['test', 'mute'] };
      }
      const { version, names } = await testNut(lab, place);
      return {
        name: 'NUT',
        version,
        about: names.length === 1 ? names[0] : `${names.length} UPSes`,
        cannot: lab.config.user ? [] : ['test', 'mute'],
      };
    },
  },
  collect: { status: { every: '10s', run: collectUps } },
  actions: {
    test: { on: 'ups', run: (lab, { item }) => command(lab, item, 'testCommand') },
    mute: { on: 'ups', run: (lab, { item }) => command(lab, item, 'muteCommand') },
  },
});
