import { app, definePlugin, machine, part, platform } from '@labstead/sdk';
import { many } from '../_media/api.ts';
import { power, readLogs, updateStack } from './src/act.ts';
import { collectHosts, collectUsage } from './src/collect.ts';
import { readEnvironments } from './src/environments.ts';

interface Status {
  Version?: string;
  InstanceID?: string;
}

export default definePlugin({
  id: 'portainer',
  name: 'Portainer',
  what: 'Docker hosts that Portainer manages',
  about: 'Shows and controls the apps on every Docker host in Portainer, and updates its stacks.',
  group: 'Cluster',
  popular: 59,
  logo: 'portainer',
  provides: { platform, machine, app, part },
  sees: [part],
  rank: { machine: 5, app: -5, part: -5, platform: -5 },
  finds: {
    images: ['portainer/portainer-ce', 'portainer/portainer-ee', 'portainer/portainer'],
    charts: ['portainer'],
    port: 9000,
    probe: { path: '/api/system/status', contains: '"InstanceID"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'https://192.0.2.10:9443' },
      token: { type: 'secret', label: 'Access token' },
    },
    headers: { 'X-API-Key': '{token}' },
    guide: {
      get: 'Create access token',
      steps: [
        'Select the user name at the top right, then *My account*',
        'Select *Add access token* under *Access tokens*',
        'Use an administrator. Other users only see what was shared with them',
      ],
      access: 'Everything the user can do',
      wide: true,
      why: 'A token has all rights of its user, and only an administrator sees every app',
      open: { label: 'Open account', path: '/#!/account' },
      docs: 'https://docs.portainer.io/api/access',
    },
    test: async (lab) => {
      const status = await lab.get<Status>('/api/system/status');
      if (!status?.InstanceID) throw new Error('There is no Portainer 2.17 or newer at this address');
      const environments = await readEnvironments(lab);
      return {
        ...(status.Version && { version: status.Version }),
        same: status.InstanceID,
        about: many(environments.length, 'Docker host'),
      };
    },
  },
  collect: {
    hosts: { every: '30s', gives: ['platform', 'machine', 'app', 'part'], run: collectHosts },
    usage: { every: '1m', gives: ['app', 'part'], details: true, run: collectUsage },
  },
  actions: {
    start: { on: ['app', 'part'], timeout: '10m', run: (lab, { item }) => power(lab, item, 'start') },
    stop: { on: ['app', 'part'], timeout: '10m', run: (lab, { item }) => power(lab, item, 'stop') },
    restart: { on: ['app', 'part'], timeout: '10m', run: (lab, { item }) => power(lab, item, 'restart') },
    updateStack: {
      name: 'Update stack',
      icon: 'update',
      on: 'app',
      permission: 'updates',
      what: 'Downloads the images of the whole stack again and starts it with them.',
      confirm: 'Update the stack of {name}? Its apps restart.',
      busy: 'Updating…',
      done: 'Updated',
      timeout: '30m',
      run: (lab, { item }) => updateStack(lab, item),
    },
  },
  logs: { on: ['app', 'part'], read: readLogs },
});
