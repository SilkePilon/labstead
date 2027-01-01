import { definePlugin, folder, HttpError, job, quota, stat } from '@labstead/sdk';
import { type Any, pageAt, type Row } from '../_media/api.ts';
import { collectQueues, hasStart, type Queue } from './queues.ts';

const GB = 1e9;
const round = (value: number) => Math.round(value * 10) / 10;

const change = async (lab: Any, name: string, command: string) => {
  await lab.put(`/api/jobs/${encodeURIComponent(name)}`, { command, force: false });
};

async function collectLibrary(lab: Any) {
  const [all, disk] = await Promise.all([lab.get<Row>('/api/server/statistics'), lab.get<Row>('/api/server/storage')]);
  const link = pageAt(lab, '/admin/server-status');
  const users = (all.usageByUser ?? []) as Row[];
  const number = (id: string, name: string, value: number, unit: string, order: number) => ({
    id,
    name,
    value,
    unit,
    order,
    link,
  });
  return {
    stat: [
      number('photos', 'Photos', all.photos, 'photos', 1),
      number('videos', 'Videos', all.videos, 'videos', 2),
      number('users', 'Users', users.length, 'users', 3),
      number('storage', 'Storage used', round(all.usage / GB), 'GB', 4),
      number('free', 'Free space', round(disk.diskAvailableRaw / GB), 'GB', 5),
    ],
    folder: {
      id: 'library',
      name: 'Photos and videos',
      type: 'photos' as const,
      size: all.usage,
      items: all.photos + all.videos,
      largest: [...users]
        .sort((a, b) => b.usage - a.usage)
        .slice(0, 50)
        .map(({ userName, usage, photos, videos }) => ({ name: userName, size: usage, items: photos + videos })),
      link,
    },
    quota: users
      .filter(({ quotaSizeInBytes }) => quotaSizeInBytes > 0)
      .map(({ userId, userName, usage, quotaSizeInBytes }) => ({
        id: userId,
        name: `${userName} on Immich`,
        used: Math.min(100, round((usage / quotaSizeInBytes) * 100)),
        plan: `${round(quotaSizeInBytes / GB)} GB`,
        link: pageAt(lab, `/admin/users/${userId}`),
      })),
  };
}

const readQueues = (lab: Any) =>
  lab.get<Queue[]>('/api/queues').catch((error: unknown) => {
    if (error instanceof HttpError && error.status === 404)
      throw new Error('This version is too old, 2.4 or newer is needed');
    throw error;
  });

export default definePlugin({
  id: 'immich',
  name: 'Immich',
  what: 'Photos, storage per user and job queues',
  about:
    'Shows the number of photos and videos, the storage of every user and the job queues, and starts and pauses queues. Never shows a photo.',
  group: 'Media',
  popular: 87,
  logo: 'immich',
  provides: { stat, folder, quota, job },
  finds: [
    {
      images: ['ghcr.io/immich-app/immich-server', 'altran1502/immich-server'],
      charts: ['immich'],
      port: 2283,
      probe: { path: '/api/server/features', contains: '"smartSearch"' },
    },
    {
      images: ['ghcr.io/imagegenius/immich'],
      port: 8080,
      probe: { path: '/api/server/features', contains: '"smartSearch"' },
    },
  ],
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:2283' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { 'x-api-key': '{key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Sign in as admin, open *Account Settings*, then *API Keys*',
        'Select *New API Key* and turn off *Select all*',
        'Choose *server.about*, *server.statistics*, *server.storage*, *queue.read*',
        'To start and pause queues, add *queue.update* and *job.create*',
      ],
      access: 'Numbers and job queues, never photos',
      open: { label: 'Open API keys', path: '/user-settings?isOpen=api-keys' },
      docs: 'https://docs.immich.app/features/command-line-interface/#obtain-the-api-key',
    },
    test: async (lab) => {
      const { version } = await lab.get<{ version: string }>('/api/server/about');
      const [{ permissions }] = await Promise.all([
        lab.get<{ permissions: string[] }>('/api/api-keys/me'),
        readQueues(lab),
        lab.get('/api/server/statistics'),
      ]);
      const may = (name: string) => permissions.includes('all') || permissions.includes(name);
      return {
        version: version.replace(/^v/, ''),
        cannot: [...(may('job.create') ? [] : ['run']), ...(may('queue.update') ? [] : ['enable', 'disable'])],
      };
    },
  },
  collect: {
    library: { every: '15m', gives: ['stat', 'folder', 'quota'], run: collectLibrary },
    queues: {
      every: '30s',
      gives: ['job'],
      run: async (lab) => ({ job: collectQueues(await readQueues(lab), pageAt(lab, '/admin/queues')) }),
    },
  },
  actions: {
    run: {
      on: 'job',
      run: async (lab, { item }) => {
        if (!hasStart(item.id)) throw new Error('Immich starts this queue itself');
        const { statistics } = await lab.get<Queue>(`/api/queues/${encodeURIComponent(item.id)}`);
        if (statistics.failed) await change(lab, item.id, 'clear-failed');
        await change(lab, item.id, 'start');
        lab.refresh('queues');
      },
    },
    disable: {
      on: 'job',
      run: async (lab, { item }) => {
        await lab.put(`/api/queues/${encodeURIComponent(item.id)}`, { isPaused: true });
        lab.refresh('queues');
      },
    },
    enable: {
      on: 'job',
      run: async (lab, { item }) => {
        await lab.put(`/api/queues/${encodeURIComponent(item.id)}`, { isPaused: false });
        lab.refresh('queues');
      },
    },
  },
});
