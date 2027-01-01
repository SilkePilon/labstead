import { definePlugin, device, HostError, HttpError, issue, syncFolder } from '@labstead/sdk';
import type { Any, Row } from '../_media/api.ts';
import { collectConflicts, collectDevices, collectFolders, forget, markChanged, ownId } from './folders.ts';

const WATCHED = [
  'StateChanged',
  'FolderSummary',
  'FolderErrors',
  'ConfigSaved',
  'DeviceConnected',
  'DeviceDisconnected',
].join();
const WAIT = 50;

interface Event {
  id: number;
  type: string;
  data: Row;
}

const setPaused = async (lab: Any, kind: string, id: string, paused: boolean) => {
  await lab.patch(`/rest/config/${kind === 'device' ? 'devices' : 'folders'}/${encodeURIComponent(id)}`, { paused });
  markChanged(id);
  lab.refresh(kind === 'device' ? 'devices' : 'folders');
};

export default definePlugin({
  id: 'syncthing',
  name: 'Syncthing',
  what: 'Synced folders, devices and conflicts',
  about:
    'Shows the progress and errors of synced folders and the devices they are shared with. Never shows names of files.',
  group: 'Files',
  popular: 64,
  logo: 'syncthing',
  provides: { syncFolder, device, issue },
  rank: { device: -10 },
  finds: {
    images: ['syncthing/syncthing', 'ghcr.io/syncthing/syncthing', 'linuxserver/syncthing'],
    charts: ['syncthing'],
    port: 8384,
    probe: { path: '/', contains: "' | Syncthing'" },
    unlock: [
      { field: 'key', env: 'STGUIAPIKEY' },
      { field: 'key', file: '/config/config.xml', pattern: '<apikey>([^<]+)</apikey>' },
      { field: 'key', file: '/var/syncthing/config/config.xml', pattern: '<apikey>([^<]+)</apikey>' },
    ],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8384' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { 'X-API-Key': '{key}' },
    guide: {
      get: 'Find API key',
      steps: ['Open *Actions* at the top right, then *Settings*', 'Copy the *API Key* under *General*'],
      access: 'Everything in Syncthing',
      wide: true,
      why: 'Syncthing has one key for everything',
      open: { label: 'Open Syncthing', path: '/' },
      docs: 'https://docs.syncthing.net/dev/rest.html#api-key',
    },
    test: async (lab) => {
      const { version } = await lab.get<{ version: string }>('/rest/system/version').catch((error: unknown) => {
        if (error instanceof HttpError && error.status === 403) throw new HostError('login', 'The key is wrong');
        throw error;
      });
      const me = await ownId(lab);
      const { name } = await lab.get<{ name: string }>(`/rest/config/devices/${me}`);
      return { name: name ? `Syncthing on ${name}` : undefined, version: version.replace(/^v/, ''), same: me };
    },
  },
  collect: {
    folders: { every: '5m', gives: ['syncFolder'], run: async (lab) => ({ syncFolder: await collectFolders(lab) }) },
    devices: { every: '5m', gives: ['device'], run: async (lab) => ({ device: await collectDevices(lab) }) },
    conflicts: { every: '5m', gives: ['issue'], run: async (lab) => ({ issue: await collectConflicts(lab) }) },
  },
  watch: async (lab) => {
    forget();
    let since = 0;
    for (;;) {
      const events = await lab.get<Event[] | null>('/rest/events', {
        query: { events: WATCHED, since, timeout: WAIT, ...(since ? {} : { limit: 1 }) },
        timeout: `${WAIT + 20}s`,
      });
      if (!events?.length) continue;
      since = events.at(-1)!.id;
      for (const { data } of events) if (data?.folder) markChanged(data.folder);
      const hasDevices = events.some(({ type }) => type.startsWith('Device') || type === 'ConfigSaved');
      if (hasDevices) lab.refresh('devices');
      lab.refresh('folders');
      await lab.sleep('3s');
    }
  },
  actions: {
    sync: {
      on: 'syncFolder',
      run: async (lab, { item }) => {
        await lab.post('/rest/db/scan', undefined, { query: { folder: item.id }, timeout: '2m' });
        markChanged(item.id);
        for (const collector of ['folders', 'conflicts']) lab.refresh(collector);
      },
    },
    pause: {
      name: 'Pause',
      icon: 'pause',
      permission: 'jobs',
      busy: 'Pausing…',
      done: 'Paused',
      on: ['syncFolder', 'device'],
      run: (lab, { item }) => setPaused(lab, item.kind, item.id, true),
    },
    resume: {
      name: 'Resume',
      icon: 'play',
      permission: 'jobs',
      busy: 'Resuming…',
      done: 'Resumed',
      on: ['syncFolder', 'device'],
      run: (lab, { item }) => setPaused(lab, item.kind, item.id, false),
    },
  },
});
