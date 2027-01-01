import { count, definePlugin, event, folder, HostError, job, stat, stream, unused, update } from '@labstead/sdk';
import { identityOf, read } from './src/api.ts';
import { collectAdded, collectCounts, collectJobs, collectUpdate, library, scan, stopScan } from './src/library.ts';
import { collectStreams, stopStream } from './src/streams.ts';

export default definePlugin({
  id: 'plex',
  name: 'Plex',
  what: 'Active streams, library and scans',
  about: 'Shows who is watching what and how, the size of every library and what nobody plays, and scans libraries.',
  group: 'Media',
  popular: 69,
  logo: 'plex',
  provides: { stream, stat, job, folder, unused, event, update },
  finds: {
    images: [
      'plexinc/pms-docker',
      'lscr.io/linuxserver/plex',
      'linuxserver/plex',
      'ghcr.io/linuxserver/plex',
      'ghcr.io/hotio/plex',
      'hotio/plex',
      'ghcr.io/home-operations/plex',
      'binhex/arch-plex',
      'binhex/arch-plexpass',
    ],
    charts: ['plex', 'plex-media-server'],
    port: 32_400,
    probe: { path: '/identity', contains: 'machineIdentifier' },
    unlock: [
      {
        field: 'token',
        file: '/config/Library/Application Support/Plex Media Server/Preferences.xml',
        pattern: 'PlexOnlineToken="([^"]+)"',
      },
    ],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:32400' },
      token: { type: 'secret', label: 'Plex token', optional: true },
    },
    headers: { Accept: 'application/json', 'X-Plex-Token': '{token}' },
    signIn: {
      pin: 'https://plex.tv/api/v2/pins',
      check: 'https://plex.tv/api/v2/pins/{id}',
      link: 'https://plex.tv/link/?pin={code}',
      token: 'authToken',
      headers: {
        'X-Plex-Product': 'Labstead',
        'X-Plex-Device-Name': 'Labstead',
        'X-Plex-Client-Identifier': '{client}',
      },
    },
    guide: {
      get: 'Find token',
      steps: [
        'Sign in to Plex Web with the account that owns the server',
        'Open a movie, choose *Get Info* in its menu, then *View XML*',
        'Copy the text behind *X-Plex-Token=* in the address of that page',
      ],
      access: 'Everything in the Plex account',
      why: 'Plex has one kind of token, and it has the rights of the account',
      wide: true,
      open: { label: 'Open Plex Web', path: '/web' },
      docs: 'https://support.plex.tv/articles/204059436-finding-an-authentication-token-x-plex-token/',
    },
    test: async (lab) => {
      const { version, machineIdentifier } = await identityOf(lab);
      if (!machineIdentifier) throw new Error('There is no Plex at this address');
      const { friendlyName } = await read(lab, '/');
      await read(lab, '/status/sessions').catch((error: unknown) => {
        if (error instanceof HostError && ['login', 'denied'].includes(error.code))
          throw new Error('This account does not own the server. Sign in with the account of the owner');
        throw error;
      });
      return { name: friendlyName || 'Plex', version: String(version).replace(/-.*$/, ''), same: machineIdentifier };
    },
  },
  settings: {
    unplayed: count({ default: 12, min: 1, max: 120, unit: 'months', label: 'Unplayed after' }),
  },
  collect: {
    streams: { every: '5s', gives: ['stream'], run: async (lab) => ({ stream: await collectStreams(lab) }) },
    jobs: { every: '1m', gives: ['job'], run: async (lab) => ({ job: await collectJobs(lab) }) },
    counts: { every: '15m', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab) }) },
    added: { every: '15m', gives: ['event'], run: async (lab) => ({ event: await collectAdded(lab) }) },
    update: { every: '6h', gives: ['update'], run: async (lab) => ({ update: await collectUpdate(lab) }) },
    library: { every: '10m', gives: ['folder', 'unused'], run: (lab) => library.read(lab) },
  },
  actions: {
    stop: {
      on: ['stream', 'job'],
      run: async (lab, { item, input }) => {
        if (item.kind === 'job') {
          await stopScan(lab, item.id);
          lab.refresh('jobs');
          return;
        }
        await stopStream(lab, item.id, (input as { message?: string }).message);
        await lab.sleep('2s');
        lab.refresh('streams');
      },
    },
    run: {
      on: 'job',
      timeout: '6h',
      run: async (lab, { item }) => {
        await scan(lab, item.id);
        library.again();
        for (const collector of ['jobs', 'library', 'counts', 'added']) lab.refresh(collector);
      },
    },
    scan: {
      on: 'folder',
      timeout: '6h',
      run: async (lab, { item }) => {
        await scan(lab, item.id);
        library.again();
        for (const collector of ['jobs', 'library', 'counts', 'added']) lab.refresh(collector);
      },
    },
  },
});
