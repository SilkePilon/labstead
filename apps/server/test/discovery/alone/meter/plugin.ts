import { definePlugin, stat } from '@labstead/sdk';

export default definePlugin({
  id: 'meter',
  name: 'Meter',
  what: 'Runs without a container',
  about: 'Found by its port.',
  group: 'Network',
  icon: 'gauge',
  finds: { port: 28471, probe: { path: '/', contains: 'meter' } },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address' },
    },
    test: async (lab) => {
      await lab.get('/');
    },
  },
  provides: { stat },
});
