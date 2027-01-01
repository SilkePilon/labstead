import { app, definePlugin, disk, issue, job, machine, part, platform, pool, update, ups, volume } from '@labstead/sdk';
import { changeContainers, collectApps, collectUsage, installUpdate, readLogs } from './src/containers.ts';
import { changeGuest, collectSystem, readName } from './src/machine.ts';
import { archive, collectNotices } from './src/notices.ts';
import { fields } from './src/options.ts';
import { checkParity, collectJobs, collectStorage } from './src/storage.ts';

const probe = { path: '/login', contains: 'Unraid webGUI' };

export default definePlugin({
  id: 'unraid',
  name: 'Unraid',
  what: 'Array, pools, disks, apps and machines',
  about:
    'Shows an Unraid server with its array, pools, disks, shares, containers, virtual machines and notifications, and controls them.',
  group: 'Storage',
  popular: 60,
  logo: 'unraid',
  provides: { platform, machine, pool, disk, volume, app, part, job, issue, ups, update },
  sees: [part],
  rank: { machine: 50, disk: 20, pool: 20, app: -5, part: -5 },
  finds: [
    { port: 80, probe },
    { port: 443, https: true, probe },
  ],
  connect: {
    fields,
    headers: { 'x-api-key': '{key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Open *Settings*, *Management Access*, *API Keys* and create a key',
        'Choose the role *VIEWER*, which can only read',
        'To control apps and machines, add update for *DOCKER*, *VMS* and *ARRAY*',
        'Copy the key',
      ],
      access: 'Read only, or what the key allows',
      open: { label: 'Open API keys', path: '/Settings/ManagementAccess' },
      docs: 'https://docs.unraid.net/API/how-to-use-the-api/',
    },
    test: readName,
  },
  collect: {
    system: { every: '20s', gives: ['platform', 'machine', 'ups'], run: collectSystem },
    storage: { every: '1m', gives: ['pool', 'disk', 'volume'], run: collectStorage },
    apps: { every: '30s', gives: ['app', 'part', 'update'], run: collectApps },
    usage: { every: '1m', gives: ['app', 'part'], details: true, run: collectUsage },
    jobs: { every: '5m', gives: ['job'], run: collectJobs },
    notices: { every: '2m', gives: ['issue'], run: collectNotices },
  },
  actions: {
    start: {
      on: ['app', 'part', 'machine'],
      timeout: '10m',
      run: (lab, { item }) =>
        item.kind === 'machine' ? changeGuest(lab, item, 'start') : changeContainers(lab, item, 'start'),
    },
    stop: {
      on: ['app', 'part', 'job'],
      timeout: '10m',
      run: (lab, { item }) => (item.kind === 'job' ? checkParity(lab, false) : changeContainers(lab, item, 'stop')),
    },
    restart: { on: ['app', 'part'], timeout: '10m', run: (lab, { item }) => changeContainers(lab, item, 'restart') },
    shutdown: { on: 'machine', timeout: '10m', run: (lab, { item }) => changeGuest(lab, item, 'stop') },
    reboot: { on: 'machine', run: (lab, { item }) => changeGuest(lab, item, 'reboot') },
    powerOff: { on: 'machine', run: (lab, { item }) => changeGuest(lab, item, 'forceStop') },
    check: { on: 'pool', run: (lab) => checkParity(lab, true) },
    stopCheck: { on: 'pool', run: (lab) => checkParity(lab, false) },
    run: { on: 'job', run: (lab) => checkParity(lab, true) },
    resolve: { on: 'issue', run: (lab, { item }) => archive(lab, item) },
  },
  updates: { on: ['update'], install: (lab, { update: item }) => installUpdate(lab, item) },
  logs: { on: ['app', 'part'], read: readLogs },
});
