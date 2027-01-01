import { definePlugin, stat } from '@labstead/sdk';

export default definePlugin({
  id: 'ghost',
  name: 'Ghost',
  what: 'Runs without a container',
  about: 'Found by its port.',
  group: 'Network',
  icon: 'gauge',
  finds: { port: 28473, probe: { path: '/', contains: 'ghost' } },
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
