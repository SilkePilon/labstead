import { definePlugin, HttpError, issue, machine } from '@labstead/sdk';
import { many } from '../_media/api.ts';
import { collectAlerts } from './src/alerts.ts';
import { readHistory } from './src/history.ts';
import { collectMachines, readNodes } from './src/machines.ts';

export default definePlugin({
  id: 'netdata',
  name: 'Netdata',
  what: 'Machines with their history and alerts',
  about: 'Shows every machine that sends its values to this Netdata, with their history and raised alerts.',
  group: 'Metrics',
  popular: 63,
  logo: 'netdata',
  provides: { machine, issue },
  rank: { machine: 10 },
  finds: {
    images: ['netdata/netdata'],
    charts: ['netdata'],
    port: 19999,
    probe: { path: '/api/v1/info', contains: '"mirrored_hosts"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:19999' },
      user: { type: 'text', label: 'User', optional: true },
      password: { type: 'secret', label: 'Password', optional: true },
    },
    basic: { user: '{user}', password: '{password}' },
    guide: {
      get: 'About the password',
      steps: [
        'Leave it empty. Netdata itself has no password',
        'Enter one when a proxy in front of Netdata asks for it',
        'With several machines, connect the *parent* they send their values to',
      ],
      access: 'Read only',
      docs: 'https://learn.netdata.cloud/docs/netdata-parents',
    },
    test: async (lab) => {
      const info = await lab.get<{ version?: string; uid?: string }>('/api/v1/info');
      if (!info?.version || !info.uid) throw new Error('There is no Netdata at this address');
      const nodes = await readNodes(lab).catch((error: unknown) => {
        if (error instanceof HttpError && [400, 404].includes(error.status))
          throw new Error('This version is too old, 1.40 or newer is needed');
        throw error;
      });
      return { version: info.version.replace(/^v/, ''), same: info.uid, about: many(nodes.length, 'machine') };
    },
  },
  collect: {
    machines: { every: '15s', gives: ['machine'], run: collectMachines },
    alerts: { every: '30s', gives: ['issue'], run: collectAlerts },
  },
  history: { on: ['machine'], read: readHistory },
});
