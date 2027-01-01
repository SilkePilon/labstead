import { definePlugin, disk, issue, job, machine, platform, pool, update, volume } from '@labstead/sdk';
import { collectJobs, LONGEST_RUN, runJob, switchTask } from './src/jobs.ts';
import { collectServices, collectSystem, power, readName } from './src/machine.ts';
import { fields } from './src/options.ts';
import { signIn } from './src/rpc.ts';
import { checkRaid, collectStorage } from './src/storage.ts';
import { collectUpdates, installUpdates, searchUpdates } from './src/updates.ts';

const probe = { path: '/', contains: '<title>openmediavault' };

export default definePlugin({
  id: 'openmediavault',
  name: 'openmediavault',
  what: 'File systems, RAID, disks and updates',
  about:
    'Shows an openmediavault server with its file systems, RAID, disks, shared folders, services and tasks, and installs updates.',
  group: 'Storage',
  popular: 45,
  logo: 'openmediavault',
  provides: { platform, machine, pool, disk, volume, job, issue, update },
  rank: { machine: 45, disk: 15, pool: 15 },
  finds: [
    { port: 80, probe },
    { port: 443, https: true, probe },
  ],
  connect: {
    fields,
    cookies: true,
    session: signIn,
    guide: {
      get: 'Create user',
      steps: [
        'Open *Users*, *Users* and create a user for this site',
        'Add it to the group *openmediavault-admin* and save',
        'Apply the change, then enter the user and its password',
      ],
      access: 'Everything in openmediavault',
      wide: true,
      why: 'Other users see nothing but the name of the server',
      open: { label: 'Open users', path: '/#/usermgmt/users' },
      docs: 'https://docs.openmediavault.org/en/stable/administration/users.html',
    },
    test: readName,
  },
  collect: {
    system: { every: '30s', gives: ['platform', 'machine'], run: collectSystem },
    storage: { every: '2m', gives: ['pool', 'disk', 'volume'], run: collectStorage },
    services: { every: '2m', gives: ['issue'], run: collectServices },
    jobs: { every: '5m', gives: ['job'], run: collectJobs },
    updates: { every: '3h', gives: ['update'], run: collectUpdates },
  },
  actions: {
    reboot: { on: 'machine', run: (lab) => power(lab, 'reboot') },
    shutdown: { on: 'machine', run: (lab) => power(lab, 'shutdown') },
    searchUpdates: {
      name: 'Search for updates',
      icon: 'search',
      on: 'machine',
      permission: 'updates',
      what: 'Reads the package lists again.',
      busy: 'Searching…',
      done: 'Searched',
      timeout: '10m',
      run: searchUpdates,
    },
    check: { on: 'pool', run: (lab, { item }) => checkRaid(lab, item.id, true) },
    stopCheck: { on: 'pool', run: (lab, { item }) => checkRaid(lab, item.id, false) },
    run: { on: 'job', timeout: LONGEST_RUN, run: (lab, { item }) => runJob(lab, item.id) },
    enable: { on: 'job', timeout: '5m', run: (lab, { item }) => switchTask(lab, item.id, true) },
    disable: { on: 'job', timeout: '5m', run: (lab, { item }) => switchTask(lab, item.id, false) },
  },
  updates: { on: ['update'], install: installUpdates },
});
