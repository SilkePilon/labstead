import { definePlugin, stat } from '@labstead/sdk';

export default definePlugin({
  id: 'films',
  name: 'Films',
  what: 'Films of the test',
  about: 'Needs a key that the app keeps in a file.',
  group: 'Media',
  icon: 'film',
  finds: {
    images: ['films/server'],
    port: 8096,
    probe: { path: '/info', contains: 'films' },
    unlock: [{ field: 'token', file: '/config/films.json', pattern: '"key": "([^"]+)"' }],
  },
  connect: {
    fields: { address: { type: 'address', label: 'Address' }, token: { type: 'secret', label: 'API key' } },
    headers: { 'X-Key': '{token}' },
    test: async (lab) => {
      await lab.get('/films');
    },
  },
  provides: { stat },
  collect: {
    all: {
      every: '30s',
      run: async (lab) => ({ stat: [{ id: 'films', name: 'Films', value: await lab.get<number>('/films') }] }),
    },
  },
});
