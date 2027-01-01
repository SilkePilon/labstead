import { type Draft, definePlugin, HostError, job, stat, stream } from '@labstead/sdk';
import { streamsOf } from '../_emby/sessions.ts';
import { type Any, listOf, MINUTE, pageAt, type Row, timeOf } from '../_media/api.ts';
import { play, playWidget } from '../_media/play.ts';
import { placeOf } from '../_media/words.ts';

const BEHIND_SERVER = -10;
const itemPage = (lab: Any, id: string) => pageAt(lab, `/libraries/item/${encodeURIComponent(id)}`);

const syncs = [
  {
    id: 'full',
    name: 'Sync libraries',
    log: 'Full Jellyfin Sync',
    task: 'JellyfinSync',
    minutes: 1440,
    path: 'beginSync',
  },
  {
    ...{ id: 'recent', name: 'Sync new items', log: 'Recently Added Sync', task: 'PartialJellyfinSync' },
    ...{ minutes: 60, path: 'beginPartialSync' },
  },
];
const states = { Success: 'succeeded', Failed: 'failed', Running: 'running' } as const;

async function collectStreams(lab: Any): Promise<Draft<typeof stream>[]> {
  const sessions = await lab.get<Row[]>('/proxy/getSessions');
  if (!Array.isArray(sessions)) throw new HostError('answer');
  return streamsOf(sessions, (id) => itemPage(lab, id)).map((one) => ({ ...one, cannot: ['stop'] }));
}

async function collectPlays(lab: Any): Promise<Draft<typeof play>[]> {
  const { results } = await lab.get<Row>('/stats/getPlaybackActivity', { query: { size: 25, page: 1 } });
  return listOf<Row>(results).flatMap((row) => {
    const endedAt = timeOf(row.ActivityDateInserted);
    if (!endedAt) return [];
    const took = (Number(row.PlaybackDuration) || 0) * 1000;
    const isEpisode = Boolean(row.SeriesName);
    return [
      {
        id: String(row.Id),
        name: String((isEpisode ? row.SeriesName : row.NowPlayingItemName) ?? row.FullName),
        note: isEpisode ? (placeOf(row.SeasonNumber, row.EpisodeNumber) ?? row.NowPlayingItemName) : undefined,
        link: itemPage(lab, row.EpisodeId ?? row.NowPlayingItemId),
        at: endedAt - took,
        user: row.UserName || undefined,
        type: isEpisode ? ('series' as const) : undefined,
        took: took || undefined,
        device: row.DeviceName || row.Client || undefined,
        method: /transcode/i.test(row.PlayMethod ?? '') ? ('transcoding' as const) : ('direct' as const),
      },
    ];
  });
}

async function collectCounts(lab: Any): Promise<Draft<typeof stat>[]> {
  const { stats } = await lab.get<Row>('/stats/getViewsOverTime', { query: { days: 30 } });
  const cells = listOf<Row>(stats).flatMap(({ Key: _, ...libraries }) => Object.values(libraries) as Row[]);
  const sum = (key: string) => cells.reduce((total, cell) => total + (Number(cell?.[key]) || 0), 0);
  const rows: [id: string, name: string, value: number][] = [
    ['plays', 'Plays in 30 days', sum('count')],
    ['hours', 'Watched in 30 days', Math.round(sum('duration') / 60)],
  ];
  return rows.map(([id, name, value], order) => ({
    ...{ id, name, value, unit: id, order: order + 1, link: pageAt(lab, '/statistics') },
  }));
}

async function collectJobs(lab: Any): Promise<Draft<typeof job>[]> {
  const [logs, settings] = await Promise.all([
    lab.get<Row[]>('/logs/getLogs'),
    lab.get<Row>('/api/getTaskSettings').catch(() => ({}) as Row),
  ]);
  return syncs.map(({ id, name, log, task, minutes }) => {
    const last = listOf<Row>(logs).find((row) => row.Name === log);
    const state = states[last?.Result as keyof typeof states] ?? 'scheduled';
    const lastAt = timeOf(last?.TimeRun);
    const every = (Number(settings?.[task]?.Interval) || minutes) * MINUTE;
    return {
      ...{ id, name, state, enabled: true, every, lastAt, link: pageAt(lab, '/settings') },
      nextAt: lastAt && state !== 'running' ? Math.max(Date.now(), lastAt + every) : undefined,
      took: state === 'running' ? undefined : Number(last?.Duration) * 1000 || undefined,
      problem: state === 'failed' ? 'Jellystat could not read the media server' : undefined,
      cannot: state === 'running' ? ['run'] : [],
    };
  });
}

export default definePlugin({
  id: 'jellystat',
  name: 'Jellystat',
  what: 'Streams and watch history of Jellyfin',
  about: 'Shows who is watching what on Jellyfin or Emby, what was watched last and how much, and its sync jobs.',
  group: 'Media',
  logo: 'jellystat',
  provides: { stream, play, stat, job },
  rank: { stream: BEHIND_SERVER },
  finds: {
    images: ['ghcr.io/cyfershepard/jellystat', 'cyfershepard/jellystat'],
    charts: ['jellystat'],
    port: 3000,
    probe: { path: '/', contains: 'Jellyfin stats for the masses' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:3000' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { 'x-api-token': '{key}' },
    guide: {
      get: 'Create API key',
      steps: ['Open *Settings*, then *API Keys*', 'Enter a name and select *Add Key*', 'Copy the key from the list'],
      access: 'Everything in Jellystat',
      why: 'Jellystat has one kind of key',
      wide: true,
      open: { label: 'Open settings', path: '/settings' },
      docs: 'https://github.com/CyferShepard/Jellystat',
    },
    test: async (lab) => {
      const about = await lab.get<Row | string>('/auth/isConfigured').catch((error: unknown) => {
        if (error instanceof HostError && error.code === 'missing') return undefined;
        throw error;
      });
      if (typeof about !== 'object' || about?.state === undefined)
        throw new Error('There is no Jellystat at this address');
      if (Number(about.state) < 2) throw new Error('Jellystat is not connected to a media server yet');
      await lab.get('/api/getconfig').catch((error: unknown) => {
        throw error instanceof HostError && error.code === 'denied' ? new HostError('login') : error;
      });
      return { version: about.version };
    },
  },
  widgets: [playWidget],
  collect: {
    streams: { every: '5s', gives: ['stream'], run: async (lab) => ({ stream: await collectStreams(lab) }) },
    plays: { every: '5m', gives: ['play'], run: async (lab) => ({ play: await collectPlays(lab) }) },
    counts: { every: '30m', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab) }) },
    jobs: { every: '5m', gives: ['job'], run: async (lab) => ({ job: await collectJobs(lab) }) },
  },
  actions: {
    run: {
      on: 'job',
      timeout: '1h',
      run: async (lab, { item }) => {
        const sync = syncs.find(({ id }) => id === item.id)!;
        await lab.get(`/sync/${sync.path}`, { timeout: '1h' });
        for (const collector of ['jobs', 'plays', 'counts']) lab.refresh(collector);
      },
    },
  },
});
