import { app, definePlugin, part } from '@labstead/sdk';
import { HOUR, many } from '../_media/api.ts';
import { collectSources, readLogs, readSeries } from './src/logs.ts';

export default definePlugin({
  id: 'loki',
  name: 'Loki',
  what: 'Logs of apps',
  about: 'Shows the logs Loki keeps in the window of an app, when nothing else can read them.',
  group: 'Metrics',
  popular: 33,
  logo: 'loki',
  provides: { app },
  sees: [app, part],
  rank: { app: -50 },
  finds: {
    images: ['grafana/loki'],
    charts: ['loki'],
    port: 3100,
    probe: { path: '/loki/api/v1/status/buildinfo', contains: '"goVersion"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:3100' },
      user: { type: 'text', label: 'User', optional: true },
      password: { type: 'secret', label: 'Password', optional: true },
      tenant: { type: 'text', label: 'Tenant', optional: true, what: 'Only when Loki has auth_enabled' },
    },
    basic: { user: '{user}', password: '{password}' },
    headers: { 'X-Scope-OrgID': '{tenant}' },
    guide: {
      get: 'About the password',
      steps: ['Leave it empty. Loki itself has no password', 'Enter one when a proxy in front of Loki asks for it'],
      access: 'Read only',
      docs: 'https://grafana.com/docs/loki/latest/operations/authentication/',
    },
    test: async (lab) => {
      const build = await lab.get<{ version?: string }>('/loki/api/v1/status/buildinfo');
      if (!build?.version) throw new Error('There is no Loki at this address');
      const series = await readSeries(lab, HOUR);
      return { version: build.version, about: many(series.length, 'log stream') };
    },
  },
  collect: { sources: { every: '5m', gives: ['app'], details: true, run: collectSources } },
  logs: { on: ['app'], read: readLogs },
});
