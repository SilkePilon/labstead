import { definePlugin } from '@labstead/sdk';

export default definePlugin({
  id: 'demo',
  name: 'Demo',
  what: 'Made up values',
  about: 'The source of the demo.',
  group: 'Other',
  icon: 'box',
  connect: {
    via: 'none',
    fields: { place: { type: 'text', label: 'Place', optional: true } },
    test: async () => {},
  },
});
