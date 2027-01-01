import { definePlugin, HostError, issue, job, stat } from '@labstead/sdk';
import type { Any, Row } from '../_media/api.ts';
import { collectCounts, collectHealth, collectJobs, hasRun } from './collect.ts';

const isSuperuser = (lab: Any) =>
  lab.get<Row>('/api/ui_settings/').then(
    ({ user }) => user?.is_superuser === true,
    (error: unknown) => {
      if (error instanceof HostError && error.code === 'denied') return false;
      throw error;
    },
  );

export default definePlugin({
  id: 'paperless',
  name: 'Paperless-ngx',
  what: 'Inbox, documents and imports',
  about:
    'Shows how many documents wait in the inbox, running and failed imports and the health of its parts. Never shows titles or content.',
  group: 'Files',
  popular: 68,
  logo: 'paperless-ngx',
  provides: { stat, job, issue },
  finds: {
    images: ['ghcr.io/paperless-ngx/paperless-ngx', 'paperlessngx/paperless-ngx', 'linuxserver/paperless-ngx'],
    charts: ['paperless-ngx', 'paperless'],
    port: 8000,
    probe: { path: '/accounts/login/', contains: 'Paperless-ngx' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8000' },
      token: { type: 'secret', label: 'API token' },
    },
    headers: { Authorization: 'Token {token}' },
    guide: {
      get: 'Get API token',
      steps: [
        'Open *Users & Groups* and add a user for this site',
        'Choose *View* for *GlobalStatistics* and *SystemMonitoring*',
        'Sign in as this user and open *My Profile*',
        'Select the circular arrow next to *API Auth Token* and copy it',
      ],
      access: 'Only numbers, never documents',
      open: { label: 'Open users', path: '/usersgroups' },
      docs: 'https://docs.paperless-ngx.com/api/#authorization',
    },
    test: async (lab) => {
      const { pngx_version: version } = await lab.get<Row>('/api/status/', { timeout: '20s' });
      if (!version) throw new Error('There is no Paperless-ngx at this address');
      return { version, cannot: (await isSuperuser(lab)) ? [] : ['run'] };
    },
  },
  collect: {
    counts: { every: '2m', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab) }) },
    jobs: { every: '1m', gives: ['job'], run: async (lab) => ({ job: await collectJobs(lab) }) },
    health: { every: '5m', gives: ['issue', 'stat'], run: collectHealth },
  },
  actions: {
    run: {
      on: 'job',
      run: async (lab, { item }) => {
        if (!hasRun(item.id)) throw new Error('Paperless starts this job itself');
        await lab.post('/api/tasks/run/', { task_type: item.id });
        lab.refresh('jobs');
      },
    },
  },
});
