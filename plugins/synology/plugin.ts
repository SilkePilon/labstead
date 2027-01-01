import {
  app,
  definePlugin,
  disk,
  event,
  issue,
  job,
  machine,
  part,
  platform,
  pool,
  update,
  ups,
  volume,
} from '@labstead/sdk';
import { changeContainers, collectContainers, readLogs } from './src/containers.ts';
import { collectEvents } from './src/events.ts';
import { collectJobs, runTask, switchTask } from './src/jobs.ts';
import { collectSystem, power, readName } from './src/machine.ts';
import { fields, type NasLab } from './src/options.ts';
import { changePackage, collectPackages, collectUpdates, installPackage, isPackage } from './src/packages.ts';
import { collectStorage, scrub, testDisk } from './src/storage.ts';

const probe = {
  path: '/webapi/query.cgi?api=SYNO.API.Info&version=1&method=query&query=SYNO.API.Auth',
  contains: '"SYNO.API.Auth"',
};
const scrubbed = (id: string) => (id.startsWith('scrub/') ? id.slice('scrub/'.length) : undefined);

async function collectApps(lab: NasLab) {
  const [{ app: containers, part: parts }, packages] = await Promise.all([
    collectContainers(lab),
    collectPackages(lab),
  ]);
  return { app: [...containers, ...packages], part: parts };
}

export default definePlugin({
  id: 'synology',
  name: 'Synology',
  what: 'Volumes, disks, apps and updates of a NAS',
  about:
    'Shows a Synology NAS with its storage pools, volumes, shared folders, disks, packages and containers, and controls them.',
  group: 'Storage',
  popular: 62,
  logo: 'synology-dsm',
  provides: { platform, machine, pool, disk, volume, app, part, job, event, issue, ups, update },
  sees: [part],
  rank: { machine: 50, disk: 20, pool: 20, app: -5, part: -5 },
  finds: [
    { port: 5001, https: true, names: ['diskstation'], probe },
    { port: 5000, probe },
  ],
  connect: {
    fields,
    guide: {
      get: 'Create user',
      steps: [
        'Open *Control Panel*, *User & Group* and create a user for this site',
        'Add it to *administrators* and choose *No Access* for every shared folder',
        'Under *Applications*, allow *DSM* and deny the rest',
        'If it has *2-Factor Authentication*, enter a code of the sign-in app too',
      ],
      access: 'Everything in DSM, without the shared folders',
      wide: true,
      why: 'DSM shows disks, load and containers only to administrators',
      docs: 'https://kb.synology.com/en-global/DSM/help/DSM/AdminCenter/file_user_create',
    },
    test: readName,
  },
  collect: {
    system: { every: '30s', gives: ['platform', 'machine', 'ups', 'issue'], run: collectSystem },
    storage: { every: '2m', gives: ['pool', 'disk', 'volume'], run: collectStorage },
    apps: { every: '30s', gives: ['app', 'part'], run: collectApps },
    jobs: { every: '5m', gives: ['job'], run: collectJobs },
    events: { every: '5m', gives: ['event'], run: collectEvents },
    updates: { every: '6h', gives: ['update'], run: collectUpdates },
  },
  actions: {
    start: {
      on: ['app', 'part'],
      timeout: '10m',
      run: (lab, { item }) =>
        isPackage(item.id) ? changePackage(lab, item.id, 'start') : changeContainers(lab, item, 'start'),
    },
    stop: {
      on: ['app', 'part', 'job'],
      timeout: '10m',
      run: (lab, { item }) => {
        if (item.kind === 'job') return scrub(lab, scrubbed(item.id) ?? '', false);
        return isPackage(item.id) ? changePackage(lab, item.id, 'stop') : changeContainers(lab, item, 'stop');
      },
    },
    restart: { on: ['app', 'part'], timeout: '10m', run: (lab, { item }) => changeContainers(lab, item, 'restart') },
    reboot: { on: 'machine', run: (lab) => power(lab, 'reboot') },
    shutdown: { on: 'machine', run: (lab) => power(lab, 'shutdown') },
    check: { on: 'pool', run: (lab, { item }) => scrub(lab, item.id, true) },
    stopCheck: { on: 'pool', run: (lab, { item }) => scrub(lab, item.id, false) },
    test: { on: 'disk', run: (lab, { item, input }) => testDisk(lab, item.id, input.length) },
    run: {
      on: 'job',
      run: (lab, { item }) => {
        const pool = scrubbed(item.id);
        return pool ? scrub(lab, pool, true) : runTask(lab, item.id);
      },
    },
    enable: { on: 'job', run: (lab, { item }) => switchTask(lab, item.id, true) },
    disable: { on: 'job', run: (lab, { item }) => switchTask(lab, item.id, false) },
  },
  updates: {
    on: ['update'],
    install: async (lab, { update: item }) => {
      if (!isPackage(item.id)) throw new Error('Install DSM updates in DSM under Control Panel, Update & Restore');
      await installPackage(lab, item.id);
    },
  },
  logs: { on: ['app', 'part'], read: readLogs },
});
