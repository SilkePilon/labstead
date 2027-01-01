import { type Draft, definePlugin, HostError, issue, stat, stream } from '@labstead/sdk';
import { type Any, HOUR, listOf, pageAt, type Row } from '../_media/api.ts';
import { issuesOf } from '../_media/broken.ts';
import { play, playWidget } from '../_media/play.ts';
import { audioText, musicQuality, placeOf, screenOf, videoText, whyConverted } from '../_media/words.ts';

const OVER_PLEX = -10;
const BURN = 'burn';
const types: Record<string, 'movie' | 'series' | 'music'> = { movie: 'movie', episode: 'series', track: 'music' };
const typeOf = ({ live, media_type: type }: Row) => (Number(live) ? ('live' as const) : (types[type] ?? 'other'));

async function ask<T = Row>(lab: Any, cmd: string, query: Row = {}): Promise<T> {
  const answer = await lab.get<Row>('/api/v2', { query: { cmd, ...query } });
  const found = answer?.response as Row | undefined;
  if (!found) throw new HostError('answer');
  if (found.result === 'success') return found.data as T;
  if (/apikey/i.test(found.message ?? '')) throw new HostError('login');
  throw new HostError('service', found.message || undefined);
}

let server: string | undefined;
async function serverOf(lab: Any): Promise<string> {
  server ??= String((await ask(lab, 'get_server_info')).pms_identifier ?? '');
  return server;
}

const titleOf = (item: Row) => {
  if (item.media_type === 'episode')
    return {
      name: String(item.grandparent_title || item.title),
      note: placeOf(item.parent_media_index || undefined, item.media_index || undefined) ?? item.title,
    };
  if (item.media_type === 'track')
    return {
      name: String(item.title),
      note: [item.parent_title, item.grandparent_title].filter(Boolean).join(', ') || undefined,
    };
  return { name: String(item.full_title || item.title), note: undefined };
};
const converts = (...decisions: unknown[]) => decisions.some((one) => one === 'transcode' || one === BURN);
const itemPage = (lab: Any, key: unknown) => pageAt(lab, `/info?rating_key=${encodeURIComponent(String(key))}`);

const reasonOf = (item: Row) =>
  whyConverted({
    burns: item.stream_subtitle_decision === BURN,
    video: item.stream_video_decision === 'transcode',
    audio: item.stream_audio_decision === 'transcode',
    ...{ from: item.video_codec, to: item.stream_video_codec },
  });

async function collectStreams(lab: Any): Promise<Draft<typeof stream>[]> {
  const [{ sessions }, plex] = await Promise.all([ask(lab, 'get_activity'), serverOf(lab)]);
  return listOf<Row>(sessions).map((item) => {
    const isMusic = item.media_type === 'track';
    const isConverted = converts(
      item.transcode_decision,
      item.stream_video_decision,
      item.stream_audio_decision,
      item.stream_subtitle_decision,
    );
    const paused = item.state === 'paused';
    const kilobits = Number(item.bandwidth) || Number(item.stream_bitrate);
    return {
      id: String(item.session_key),
      ...titleOf(item),
      link: itemPage(lab, item.rating_key),
      type: typeOf(item),
      user: item.friendly_name || item.user || undefined,
      device: item.player || item.device || item.product || undefined,
      screen: screenOf(item.product, item.platform, item.device, item.player),
      paused,
      position: Number(item.view_offset) >= 0 ? Number(item.view_offset) : undefined,
      length: Number(item.duration) > 0 ? Number(item.duration) : undefined,
      quality: isMusic
        ? musicQuality(item.stream_audio_codec, item.stream_audio_bitrate)
        : item.stream_video_full_resolution?.replace(/^(4|8)k$/i, '$1K') || undefined,
      method: isConverted ? 'transcoding' : 'direct',
      reason: isConverted ? reasonOf(item) : undefined,
      bandwidth: !paused && kilobits > 0 ? (kilobits * 1000) / 8 : undefined,
      video: isMusic ? undefined : videoText(item.stream_video_codec, item.stream_video_dynamic_range),
      audio: audioText(item.stream_audio_codec, item.stream_audio_channels),
      subtitles: Number(item.subtitles) ? item.stream_subtitle_language || 'On' : undefined,
      session: plex ? `${plex}/${item.session_key}` : undefined,
    };
  });
}

async function collectPlays(lab: Any): Promise<Draft<typeof play>[]> {
  const { data } = await ask(lab, 'get_history', { length: 25, include_activity: 0 });
  return listOf<Row>(data)
    .filter(({ row_id: id, started }) => id && Number(started) > 0)
    .map((item) => ({
      id: String(item.reference_id ?? item.row_id),
      ...titleOf(item),
      link: itemPage(lab, item.rating_key),
      at: item.started * 1000,
      user: item.friendly_name || item.user || undefined,
      type: typeOf(item),
      took: Number(item.play_duration ?? item.duration) * 1000 || undefined,
      progress: Number.isFinite(Number(item.percent_complete)) ? Number(item.percent_complete) : undefined,
      device: item.player || undefined,
      method: converts(item.transcode_decision) ? 'transcoding' : 'direct',
    }));
}

async function collectCounts(lab: Any): Promise<Draft<typeof stat>[]> {
  const query = { time_range: 30, stats_count: 1000, stat_id: 'top_users' };
  const found = await ask<Row | Row[]>(lab, 'get_home_stats', query);
  const users = listOf<Row>(listOf<Row>(found).find(({ stat_id: id }) => id === 'top_users')?.rows);
  const sum = (key: string) => users.reduce((total, user) => total + (Number(user[key]) || 0), 0);
  const rows: [id: string, name: string, value: number][] = [
    ['plays', 'Plays in 30 days', sum('total_plays')],
    ['hours', 'Watched in 30 days', Math.round((sum('total_duration') * 1000) / HOUR)],
    ['users', 'Active users in 30 days', users.length],
  ];
  return rows.map(([id, name, value], order) => ({
    ...{ id, name, value, unit: id, order: order + 1, link: pageAt(lab, '/graphs') },
  }));
}

async function collectHealth(lab: Any): Promise<Draft<typeof issue>[]> {
  const { connected } = await ask(lab, 'server_status');
  return issuesOf(lab, [
    {
      ...{ id: 'plex', name: 'Plex not reachable from Tautulli', titles: [], level: 'bad' },
      count: connected === false ? 1 : 0,
      reason: 'Streams are not recorded',
      link: pageAt(lab, '/settings'),
    },
  ]);
}

export default definePlugin({
  id: 'tautulli',
  name: 'Tautulli',
  what: 'Streams and watch history of Plex',
  about: 'Shows who is watching what on Plex, what was watched last and how much, and stops streams.',
  group: 'Media',
  logo: 'tautulli',
  provides: { stream, play, stat, issue },
  rank: { stream: OVER_PLEX },
  finds: {
    images: [
      ...['lscr.io/linuxserver/tautulli', 'linuxserver/tautulli', 'ghcr.io/hotio/tautulli'],
      ...['ghcr.io/tautulli/tautulli', 'tautulli/tautulli', 'ghcr.io/home-operations/tautulli'],
    ],
    charts: ['tautulli'],
    port: 8181,
    probe: { path: '/api/v2', status: [200, 400, 401], contains: 'Parameter apikey is required' },
    unlock: [{ field: 'key', file: '/config/config.ini', pattern: '(?:^|\\n)api_key\\s*=\\s*"?(\\w+)' }],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8181' },
      key: { type: 'secret', label: 'API key' },
    },
    query: { apikey: '{key}' },
    guide: {
      get: 'Find API key',
      steps: [
        'Open *Settings*, then *Web Interface*, and select *Show Advanced*',
        'Scroll to *API* and check that *Enable API* is on',
        'Copy the *API key*',
      ],
      access: 'Everything in Tautulli',
      why: 'Tautulli has one key for everything',
      wide: true,
      open: { label: 'Open settings', path: '/settings#tab_tabs-web_interface' },
      docs: 'https://github.com/Tautulli/Tautulli/wiki/Tautulli-API-Reference',
    },
    test: async (lab) => {
      const info = await ask(lab, 'get_tautulli_info').catch((error: unknown) => {
        if (error instanceof HostError && ['missing', 'answer'].includes(error.code))
          throw new Error('There is no Tautulli at this address');
        throw error;
      });
      server = undefined;
      await serverOf(lab);
      return { version: String(info.tautulli_version ?? '').replace(/^v/, '') || undefined };
    },
  },
  widgets: [playWidget],
  collect: {
    streams: { every: '5s', gives: ['stream'], run: async (lab) => ({ stream: await collectStreams(lab) }) },
    plays: { every: '5m', gives: ['play'], run: async (lab) => ({ play: await collectPlays(lab) }) },
    counts: { every: '30m', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab) }) },
    health: { every: '2m', gives: ['issue'], run: async (lab) => ({ issue: await collectHealth(lab) }) },
  },
  actions: {
    stop: {
      on: 'stream',
      run: async (lab, { item, input }) => {
        await ask(lab, 'terminate_session', { session_key: item.id, message: input.message || undefined });
        await lab.sleep('2s');
        lab.refresh('streams');
        lab.refresh('plays');
      },
    },
  },
});
