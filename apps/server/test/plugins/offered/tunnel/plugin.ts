import { definePlugin } from '@labstead/sdk';

export default definePlugin({
  id: 'tunnel',
  name: 'Tunnel',
  what: 'Devices of a tunnel',
  about: 'Reads a tunnel without an address.',
  group: 'Other',
  icon: 'box',
  connect: {
    via: 'none',
    fields: { place: { type: 'text', label: 'Place', optional: true } },
    test: async () => {},
  },
});
