import { definePlugin, stat } from '@labstead/sdk';

export default definePlugin({
  id: 'vault',
  name: 'Vault',
  what: 'Runs without a container',
  about: 'Found by its port.',
  group: 'Network',
  icon: 'gauge',
  finds: { port: 28472, probe: { path: '/', contains: 'vault' } },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address' },
      key: { type: 'secret', label: 'API key' },
    },
    test: async (lab) => {
      await lab.get('/', { headers: { 'x-key': lab.secret('key') } });
    },
  },
  provides: { stat },
});
