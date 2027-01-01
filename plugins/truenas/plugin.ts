import { app, definePlugin, disk, issue, job, machine, platform, pool, update, volume } from '@labstead/sdk';
import { changeApp, power } from './src/act.ts';
import { collectAlerts, dismiss } from './src/alerts.ts';
import { collectSystem, watch } from './src/collect.ts';
import { readHistory } from './src/history.ts';
import { collectJobs, runJob, scrub, switchJob } from './src/jobs.ts';
import { readLogs } from './src/logs.ts';
import { readName } from './src/machine.ts';
import { fields } from './src/options.ts';
import { collectStorage } from './src/storage.ts';
import { collectUpdates, install } from './src/updates.ts';

export default definePlugin({
  id: 'truenas',
  name: 'TrueNAS',
  what: 'Pools, disks, apps, machines and updates',
  about:
    'Shows a TrueNAS server with its pools, datasets, disks, apps, virtual machines and alerts, controls them and installs updates.',
  group: 'Storage',
  popular: 47,
  logo: 'truenas',
  provides: { platform, machine, pool, disk, volume, app, job, issue, update },
  rank: { machine: 50, disk: 20, pool: 20 },
  finds: [
    { port: 443, https: true, probe: { path: '/ui/', contains: '<title>TrueNAS' } },
    { port: 80, probe: { path: '/ui/', contains: '<title>TrueNAS' } },
  ],
  connect: {
    fields,
    guide: {
      get: 'Create API key',
      steps: [
        'Open *Credentials*, *Users* and add a user for this site',
        'Give it *Readonly Admin*, or *Full Admin* to control everything',
        'Open *My API Keys* under the user menu and select *Add*',
        'Choose the user, save and copy the key. It is only shown once',
      ],
      access: 'Read only, or everything',
      open: { label: 'Open API keys', path: '/ui/credentials/users/api-keys' },
      docs: 'https://www.truenas.com/docs/scale/25.10/scaletutorials/toptoolbar/managingapikeys/',
    },
    test: readName,
  },
  watch,
  collect: {
    system: { every: '1m', gives: ['platform', 'machine', 'app'], run: collectSystem },
    storage: { every: '2m', gives: ['pool', 'disk', 'volume'], run: collectStorage },
    jobs: { every: '5m', gives: ['job'], run: collectJobs },
    alerts: { every: '5m', gives: ['issue'], run: collectAlerts },
    updates: { every: '6h', gives: ['update'], run: collectUpdates },
  },
  actions: {
    start: {
      on: ['machine', 'app'],
      timeout: '10m',
      run: (lab, { item }) => (item.kind === 'app' ? changeApp(lab, item, 'start') : power(lab, item, 'start')),
    },
    stop: {
      on: ['app', 'job'],
      timeout: '10m',
      run: (lab, { item }) => (item.kind === 'app' ? changeApp(lab, item, 'stop') : runJob(lab, item, false)),
    },
    restart: { on: 'app', timeout: '10m', run: (lab, { item }) => changeApp(lab, item, 'redeploy') },
    shutdown: { on: 'machine', timeout: '10m', run: (lab, { item }) => power(lab, item, 'shutdown') },
    reboot: { on: 'machine', timeout: '10m', run: (lab, { item }) => power(lab, item, 'reboot') },
    powerOff: { on: 'machine', run: (lab, { item }) => power(lab, item, 'powerOff') },
    check: { on: 'pool', run: (lab, { item }) => scrub(lab, item.id, 'START') },
    stopCheck: { on: 'pool', run: (lab, { item }) => scrub(lab, item.id, 'STOP') },
    run: { on: 'job', run: (lab, { item }) => runJob(lab, item, true) },
    enable: { on: 'job', run: (lab, { item }) => switchJob(lab, item, true) },
    disable: { on: 'job', run: (lab, { item }) => switchJob(lab, item, false) },
    resolve: { on: 'issue', run: (lab, { item }) => dismiss(lab, item) },
  },
  updates: { on: ['update'], install: (lab, { update: item }) => install(lab, item) },
  logs: { on: ['app'], read: readLogs },
  history: { on: ['machine'], read: readHistory },
});
