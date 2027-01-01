import { definePlugin, stat } from '@labstead/sdk';

export default definePlugin({
  id: 'shield',
  name: 'Shield',
  what: 'Opens without a key',
  about: 'Needs only an address.',
  group: 'Network',
  icon: 'shield',
  finds: { images: ['shield/server'], port: 8096, probe: { path: '/info', contains: 'shield' } },
  connect: {
    fields: { address: { type: 'address', label: 'Address' } },
    test: async (lab) => {
      await lab.get('/info');
    },
  },
  provides: { stat },
});
