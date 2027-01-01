import { app, definePlugin, disk, HostError, HttpError, issue, machine, part } from '@labstead/sdk';
import { many } from '../_media/api.ts';
import { collectAlerts } from './src/alerts.ts';
import { collectContainers, readLogs } from './src/containers.ts';
import { collectDisks } from './src/disks.ts';
import { collectMachines, readHistory, readSystems } from './src/machines.ts';

export default definePlugin({
  id: 'beszel',
  name: 'Beszel',
  what: 'Machines, containers, disks and alerts',
  about: 'Shows every system in Beszel with its history, containers, disk health and raised alerts.',
  group: 'Metrics',
  popular: 44,
  logo: 'beszel',
  provides: { machine, app, part, disk, issue },
  sees: [part],
  rank: { machine: 10, app: -6, part: -6, disk: -5 },
  finds: {
    images: ['henrygd/beszel', 'henrygd/beszel/beszel'],
    charts: ['beszel'],
    port: 8090,
    probe: { path: '/', contains: '<title>Beszel</title>' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8090' },
      key: { type: 'secret', label: 'API key', optional: true },
      user: { type: 'text', label: 'Email address', optional: true, what: 'Only for a Beszel without API keys' },
      password: { type: 'secret', label: 'Password', optional: true },
    },
    headers: { Authorization: '{key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Open *Settings*, then *API Keys*, and select *Create API key*',
        'For less rights, sign in there as a user with the role *readonly*',
        'An older Beszel has no keys. Enter an email address and password then',
      ],
      access: 'Everything the user can do',
      open: { label: 'Open API keys', path: '/settings/api-keys' },
      docs: 'https://beszel.dev/guide/rest-api',
    },
    session: async (lab) => {
      if (!lab.config.user) return { ttl: '12h' };
      const { token } = await lab
        .post<{ token: string }>('/api/collections/users/auth-with-password', {
          identity: lab.config.user,
          password: lab.secret('password'),
        })
        .catch((error: unknown) => {
          if (error instanceof HttpError && error.status === 400)
            throw new HostError('login', 'The email address or password is wrong');
          throw error;
        });
      return { headers: { Authorization: token }, ttl: '12h' };
    },
    test: async (lab) => {
      const { v: version } = await lab.get<{ v?: string }>('/api/beszel/info');
      const systems = await readSystems(lab);
      return { ...(version && { version }), about: many(systems.length, 'system') };
    },
  },
  collect: {
    machines: { every: '1m', gives: ['machine'], run: collectMachines },
    containers: { every: '1m', gives: ['app', 'part'], run: collectContainers },
    alerts: { every: '1m', gives: ['issue'], run: collectAlerts },
    disks: { every: '15m', gives: ['disk'], run: collectDisks },
  },
  history: { on: ['machine'], read: readHistory },
  logs: { on: ['part'], read: readLogs },
});
