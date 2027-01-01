import { type Draft, definePlugin, HostError, issue, stat, stream } from '@labstead/sdk';
import { reasonOf } from '../_emby/sessions.ts';
import { type Any, DAY, listOf, pageAt, type Row, timeOf } from '../_media/api.ts';
import { type Broken, issuesOf } from '../_media/broken.ts';
import { play, playWidget } from '../_media/play.ts';
import { createTwins } from '../_media/twins.ts';
import { audioText, musicQuality, placeOf, screenOf, videoText, whyConverted } from '../_media/words.ts';

const BEHIND_SERVER = -10;
const SETTLED = 10_000;
const MOST_VIOLATIONS = 10;
const types: Record<string, 'movie' | 'series' | 'music' | 'live'> = {
  ...{ movie: 'movie', episode: 'series', track: 'music', live: 'live' },
};
const withTwins = createTwins('tracearr');

const titleOf = (item: Row) => {
  if (item.mediaType === 'episode')
    return {
      name: String(item.showTitle || item.mediaTitle),
      note: placeOf(item.seasonNumber, item.episodeNumber) ?? item.mediaTitle,
    };
  if (item.mediaType === 'track')
    return { name: item.mediaTitle, note: [item.albumName, item.artistName].filter(Boolean).join(', ') || undefined };
  return { name: String(item.mediaTitle), note: undefined };
};
const isConverted = (item: Row) => item.isTranscode === true;
const deviceOf = ({ player, device, product }: Row) => player || device || product || undefined;
const whyOf = (item: Row) =>
  reasonOf(listOf<string>(item.transcodeInfo?.reasons)) ??
  whyConverted({
    burns: item.subtitleInfo?.decision === 'burn',
    video: item.videoDecision === 'transcode',
    audio: item.audioDecision === 'transcode',
    ...{ from: item.sourceVideoCodec, to: item.streamVideoCodec },
  });

function streamOf(lab: Any, item: Row): Draft<typeof stream> {
  const paused = item.state === 'paused';
  const converts = isConverted(item);
  const isMusic = item.mediaType === 'track';
  const range = item.streamVideoDetails?.dynamicRange ?? (converts ? undefined : item.sourceVideoDetails?.dynamicRange);
  const channels = item.streamAudioDetails?.channels ?? item.sourceAudioChannels;
  const codec = item.streamAudioCodec ?? item.sourceAudioCodec;
  return {
    id: item.id,
    ...titleOf(item),
    link: pageAt(lab, `/history/${encodeURIComponent(item.id)}`),
    type: types[item.mediaType] ?? 'other',
    user: item.username || undefined,
    device: deviceOf(item),
    screen: screenOf(item.device, item.platform, item.product, item.player),
    paused,
    position: Number(item.progressMs) >= 0 ? item.progressMs : undefined,
    length: Number(item.durationMs) > 0 ? item.durationMs : undefined,
    quality: isMusic ? musicQuality(codec, item.bitrate) : item.resolution || undefined,
    method: converts ? 'transcoding' : 'direct',
    reason: converts ? whyOf(item) : undefined,
    bandwidth: !paused && Number(item.bitrate) > 0 ? (item.bitrate * 1000) / 8 : undefined,
    video: isMusic ? undefined : videoText(item.streamVideoCodec ?? item.sourceVideoCodec, range),
    audio: audioText(codec, channels),
    subtitles: item.subtitleInfo ? item.subtitleInfo.language || 'On' : undefined,
  };
}

async function collectStreams(lab: Any): Promise<Draft<typeof stream>[]> {
  const { data } = await lab.get<Row>('/api/v1/public/streams');
  const rows = listOf<Row>(data).filter(({ state }) => state !== 'stopped');
  const fresh = new Set(
    rows.filter(({ startedAt }) => Date.now() - (timeOf(startedAt) ?? 0) < SETTLED).map(({ id }) => id),
  );
  const streams = await withTwins(
    lab,
    rows.map((item) => streamOf(lab, item)),
  );
  return streams.filter(({ id, session }) => session || !fresh.has(id));
}

async function collectPlays(lab: Any): Promise<Draft<typeof play>[]> {
  const { data } = await lab.get<Row>('/api/v1/public/history', { query: { pageSize: 30 } });
  return listOf<Row>(data).flatMap((item) => {
    const at = timeOf(item.startedAt);
    if (!at || !item.stoppedAt) return [];
    const type = types[item.mediaType] ?? ('other' as const);
    return [
      {
        ...{ id: item.id, ...titleOf(item), at, type },
        link: pageAt(lab, `/history/${encodeURIComponent(item.id)}`),
        user: item.user?.username || undefined,
        took: Number(item.durationMs) || undefined,
        progress:
          item.totalDurationMs > 0 && item.progressMs >= 0
            ? Math.min(100, Math.round((item.progressMs / item.totalDurationMs) * 100))
            : undefined,
        device: deviceOf(item),
        method: isConverted(item) ? ('transcoding' as const) : ('direct' as const),
      },
    ];
  });
}

async function collectCounts(lab: Any): Promise<Draft<typeof stat>[]> {
  const { totalSessions, totalUsers } = await lab.get<Row>('/api/v1/public/stats');
  return [
    {
      ...{ id: 'plays', name: 'Plays in 30 days', value: Number(totalSessions) || 0, unit: 'plays', order: 1 },
      link: pageAt(lab, '/stats/activity'),
    },
    {
      ...{ id: 'users', name: 'Users', value: Number(totalUsers) || 0, unit: 'users', order: 2 },
      link: pageAt(lab, '/users'),
    },
  ];
}

async function collectIssues(lab: Any): Promise<Draft<typeof issue>[]> {
  const [{ servers }, { data }] = await Promise.all([
    lab.get<Row>('/api/v1/public/health'),
    lab.get<Row>('/api/v1/public/violations', { query: { pageSize: 50 } }),
  ]);
  const gone = listOf<Row>(servers)
    .filter(({ online, historical }) => !online && !historical)
    .map(
      ({ id, name }): Broken => ({
        ...{ id: `server-${id}`, name: `${name} not reachable from Tracearr`, count: 1, titles: [] },
        ...{ reason: 'Streams are not recorded', level: 'bad', link: pageAt(lab, '/settings/servers') },
      }),
    );
  const open = listOf<Row>(data)
    .filter(({ acknowledged, severity }) => !acknowledged && severity !== 'low')
    .filter(({ createdAt }) => Date.now() - (timeOf(createdAt) ?? 0) < 30 * DAY)
    .slice(0, MOST_VIOLATIONS);
  return [
    ...(await issuesOf(lab, gone)),
    ...open.map(({ id, rule, user, serverName, createdAt }) => ({
      id: `violation-${id}`,
      name: String(rule?.name ?? 'Rule violation'),
      why: [user?.username, serverName].filter(Boolean).join(' on ') || undefined,
      link: pageAt(lab, `/violations/${encodeURIComponent(id)}`),
      level: 'look' as const,
      since: timeOf(createdAt)!,
    })),
  ];
}

export default definePlugin({
  id: 'tracearr',
  name: 'Tracearr',
  what: 'Streams, history and broken rules',
  about: 'Shows who is watching what on Plex, Jellyfin and Emby, what was watched last and who breaks the rules.',
  group: 'Media',
  logo: 'tracearr',
  provides: { stream, play, stat, issue },
  rank: { stream: BEHIND_SERVER },
  finds: {
    images: ['ghcr.io/connorgallopo/tracearr', 'connorgallopo/tracearr'],
    charts: ['tracearr'],
    port: 3000,
    probe: { path: '/', contains: '<title>Tracearr</title>' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:3000' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { Authorization: 'Bearer {key}' },
    guide: {
      get: 'Create API key',
      steps: ['Open *Settings*, then *General*', 'Select *Generate Key* at *Public API* and copy the key'],
      access: 'Reading, and stopping streams',
      why: 'Tracearr has one kind of key',
      wide: true,
      open: { label: 'Open settings', path: '/settings/general' },
      docs: 'https://docs.tracearr.com/',
    },
    test: async (lab) => {
      const health = await lab.get<Row | string>('/api/v1/public/health').catch((error: unknown) => {
        if (error instanceof HostError && error.code === 'missing') return undefined;
        throw error;
      });
      if (typeof health !== 'object' || !Array.isArray(health?.servers))
        throw new Error('There is no Tracearr 1.4.6 or newer at this address');
      return { version: String(health.version ?? '').replace(/^v/, '') || undefined };
    },
  },
  widgets: [playWidget],
  collect: {
    streams: { every: '5s', gives: ['stream'], run: async (lab) => ({ stream: await collectStreams(lab) }) },
    plays: { every: '5m', gives: ['play'], run: async (lab) => ({ play: await collectPlays(lab) }) },
    counts: { every: '15m', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab) }) },
    issues: { every: '2m', gives: ['issue'], run: async (lab) => ({ issue: await collectIssues(lab) }) },
  },
  actions: {
    stop: {
      on: 'stream',
      run: async (lab, { item, input }) => {
        await lab.post(`/api/v1/public/streams/${encodeURIComponent(item.id)}/terminate`, {
          reason: input.message || undefined,
        });
        await lab.sleep('2s');
        lab.refresh('streams');
        lab.refresh('plays');
      },
    },
  },
});
