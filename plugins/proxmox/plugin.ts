import { definePlugin, disk, event, issue, job, machine, platform, pool, update, volume } from '@labstead/sdk';
import { scrub, testDisk } from './src/care.ts';
import { commands } from './src/commands.ts';
import { testConnection } from './src/connect.ts';
import { collectDetails } from './src/details.ts';
import { collectEvents } from './src/events.ts';
import { readHistory } from './src/history.ts';
import { installUpdate } from './src/install.ts';
import { collectJobs, runJob, switchJob } from './src/jobs.ts';
import { readLogs } from './src/logs.ts';
import { move } from './src/move.ts';
import { fields, settings } from './src/options.ts';
import { platformHelp } from './src/platform-help.ts';
import { collectDisks } from './src/pools.ts';
import { changeGuest, reboot, shutdown, start } from './src/power.ts';
import { run } from './src/runner.ts';
import { collectSensors } from './src/sensors.ts';
import { applySetup, planSetup, readSetup } from './src/setup.ts';
import { collectState } from './src/state.ts';
import { openTerminal } from './src/terminal.ts';
import { collectUpdates } from './src/updates.ts';

export default definePlugin({
  id: 'proxmox',
  name: 'Proxmox VE',
  what: 'Nodes, guests, storage and updates',
  about:
    'Shows every node, virtual machine, container, disk and storage of a Proxmox VE server or cluster, controls them, opens consoles and installs updates one node at a time.',
  group: 'Machines',
  popular: 62,
  logo: 'proxmox',
  provides: { platform, machine, volume, pool, disk, job, event, update, issue },
  rank: { machine: 60 },
  finds: [{ port: 8006, https: true, probe: { path: '/', contains: 'Proxmox Virtual Environment' } }],
  platform: platformHelp,
  connect: {
    fields,
    headers: { authorization: 'PVEAPIToken={token}' },
    guide: {
      get: 'Create an API token',
      steps: [
        'Open *Shell* of a node in Proxmox VE',
        'Paste one of the commands below and press Enter',
        'Copy the line below *API token* into the field here',
        'By hand: *Datacenter*, *Permissions*, *API Tokens*, then *ID=secret*',
      ],
      access: 'Read only, or with control',
      why: 'The commands make a user, a role with only the needed rights, and a token',
      commands,
      open: { label: 'Open Proxmox', path: '/' },
      docs: 'https://pve.proxmox.com/wiki/User_Management#pveum_tokens',
    },
    test: testConnection,
  },
  settings,
  collect: {
    state: { every: '10s', gives: ['platform', 'machine', 'volume', 'issue'], run: collectState },
    details: { every: '2m', details: true, gives: ['machine'], run: collectDetails },
    sensors: { every: '30s', details: true, gives: ['machine'], run: collectSensors },
    disks: { every: '10m', gives: ['disk', 'pool'], run: collectDisks },
    jobs: { every: '1m', gives: ['job'], run: collectJobs },
    events: { every: '1m', gives: ['event'], run: collectEvents },
    updates: { every: '30m', gives: ['update'], run: collectUpdates },
  },
  actions: {
    start: { on: 'machine', confirm: 'Start {name}?', timeout: '5m', run: (lab, { item }) => start(lab, item) },
    shutdown: { on: 'machine', timeout: '30m', run: (lab, { item }) => shutdown(lab, item) },
    reboot: { on: 'machine', timeout: '60m', run: (lab, { item }) => reboot(lab, item) },
    powerOff: { on: 'machine', timeout: '5m', run: (lab, { item }) => changeGuest(lab, item, 'stop') },
    suspend: {
      on: 'machine',
      name: 'Suspend',
      what: 'Freezes a virtual machine. Its memory stays in use.',
      icon: 'pause',
      permission: 'machines',
      confirm: 'Suspend {name}?',
      busy: 'Suspending…',
      done: 'Suspended',
      timeout: '5m',
      run: (lab, { item }) => changeGuest(lab, item, 'suspend'),
    },
    resume: {
      on: 'machine',
      name: 'Resume',
      icon: 'play',
      permission: 'machines',
      confirm: 'Resume {name}?',
      busy: 'Resuming…',
      done: 'Resumed',
      timeout: '5m',
      run: (lab, { item }) => changeGuest(lab, item, 'resume'),
    },
    move: { on: 'machine', timeout: '12h', run: (lab, { item, input }) => move(lab, item, input.host) },
    run: { on: 'job', run: (lab, { item }) => runJob(lab, item) },
    enable: { on: 'job', run: (lab, { item }) => switchJob(lab, item, true) },
    disable: { on: 'job', run: (lab, { item }) => switchJob(lab, item, false) },
    check: { on: 'pool', run: (lab, { item }) => scrub(lab, item, true) },
    stopCheck: { on: 'pool', run: (lab, { item }) => scrub(lab, item, false) },
    test: { on: 'disk', run: (lab, { item, input }) => testDisk(lab, item, input.length) },
  },
  logs: { on: ['machine', 'job'], read: readLogs },
  terminal: { on: ['machine'], open: openTerminal },
  runner: { on: ['machine'], run },
  setup: { on: ['machine'], read: readSetup, plan: planSetup, apply: applySetup },
  updates: { on: ['update'], install: (lab, { update: item }) => installUpdate(lab, item) },
  history: { on: ['machine', 'volume'], read: readHistory },
});
