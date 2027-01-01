import { app, definePlugin } from '@labstead/sdk';

interface Status {
  version: string;
  healthy: boolean;
  startedAt: string;
}

export default definePlugin({
  id: 'my-service',
  name: 'My service',
  what: 'State and version',
  about: 'Shows if the service runs, and restarts it.',
  group: 'Other',
  icon: 'package',
  provides: { app },
  finds: { images: ['example/my-service'], port: 8080 },
  connect: {
    fields: {
      address: { type: 'address', example: 'http://192.0.2.10:8080' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { Authorization: 'Bearer {key}' },
    guide: {
      get: 'Create API key',
      steps: ['Open *Settings*, then *API keys*', 'Select *New key* and copy it'],
      access: 'Read only',
      docs: 'https://example.com/',
    },
    test: async (lab) => {
      const { version } = await lab.get<Status>('/api/status');
      return { version };
    },
  },
  collect: {
    status: {
      every: '30s',
      run: async (lab) => {
        const { version, healthy, startedAt } = await lab.get<Status>('/api/status');
        return {
          app: {
            id: 'my-service',
            name: 'My service',
            state: healthy ? 'running' : 'down',
            version,
            since: Date.parse(startedAt),
          },
        };
      },
    },
  },
  actions: {
    restart: { on: 'app', run: (lab) => lab.post('/api/restart') },
  },
});
