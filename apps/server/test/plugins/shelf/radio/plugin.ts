import { definePlugin, stat } from '@labstead/sdk';

export default definePlugin({
  id: 'radio',
  name: 'Radio',
  what: 'Stations',
  about: 'Works without an address, and with one.',
  group: 'Home',
  icon: 'bell',
  provides: { stat },
  connect: {
    via: 'none',
    optional: true,
    fields: { address: { type: 'address', optional: true } },
    test: async () => {},
  },
});
