import { definePlugin, machine } from '@labstead/sdk';
import { fields, findVersion } from './src/api.ts';
import { collectMachine } from './src/collect.ts';

export default definePlugin({
  id: 'glances',
  name: 'Glances',
  what: 'Processor, memory, disk and temperature',
  about: 'Shows any machine that runs Glances with its processor, memory, disk, network and temperature.',
  group: 'Metrics',
  popular: 62,
  logo: 'glances',
  provides: { machine },
  rank: { machine: 10 },
  finds: { images: ['nicolargo/glances'], port: 61208, probe: { path: '/', contains: '<title>Glances' } },
  connect: {
    fields,
    basic: { user: '{user}', password: '{password}' },
    guide: {
      get: 'Find password',
      steps: [
        'Leave it empty when Glances was started without a password',
        'Otherwise use the one from *glances --set-password* or *--password*',
      ],
      access: 'Read only',
      docs: 'https://glances.readthedocs.io/en/latest/quickstart.html',
    },
    test: async (lab) => ({ version: await findVersion(lab) }),
  },
  collect: { machine: { every: '15s', run: collectMachine } },
});
