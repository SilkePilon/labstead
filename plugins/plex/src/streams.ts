import { type Draft, HttpError, type stream } from '@labstead/sdk';
import { type Any, listOf, type Row } from '../../_media/api.ts';
import {
  audioText,
  musicQuality,
  placeOf,
  resolutionOf,
  screenOf,
  videoText,
  whyConverted,
} from '../../_media/words.ts';
import { ask, pagesOf, read } from './api.ts';

const VIDEO = 1;
const AUDIO = 2;
const SUBTITLE = 3;
const types: Record<string, Draft<typeof stream>['type']> = { movie: 'movie', episode: 'series', track: 'music' };

const chosen = (list: unknown) => {
  const rows = listOf<Row>(list as Row[]);
  return rows.find(({ selected }) => selected) ?? rows[0];
};
const nameOf = (item: Row): Pick<Draft<typeof stream>, 'name' | 'note'> => {
  if (item.type === 'episode')
    return { name: item.grandparentTitle ?? item.title, note: placeOf(item.parentIndex, item.index) ?? item.title };
  if (item.type === 'track')
    return {
      name: item.title,
      note: [item.parentTitle, item.grandparentTitle].filter(Boolean).join(', ') || undefined,
    };
  return { name: item.title };
};
const named: Record<string, string> = { '4k': '4K', '8k': '8K', sd: '480p' };
const qualityOf = ({ videoResolution: given, width, height }: Row) =>
  (given && (named[given] ?? (/^\d+$/.test(given) ? `${given}p` : given))) ?? resolutionOf(width, height);
const rangeOf = (video: Row | undefined) =>
  video?.DOVIPresent ? 'dolby' : video?.colorTrc ? String(video.colorTrc) : video?.displayTitle;

const reasonOf = ({ videoDecision, audioDecision, subtitleDecision, sourceVideoCodec, videoCodec: to }: Row) =>
  whyConverted({
    burns: subtitleDecision === 'burn',
    video: videoDecision === 'transcode',
    audio: audioDecision === 'transcode',
    ...{ from: sourceVideoCodec, to },
  });

function streamOf(item: Row, server: string, page: (key: string) => string): Draft<typeof stream> {
  const { Player: player = {}, Session: session, User: user, TranscodeSession: work } = item as Record<string, Row>;
  const media = chosen(item.Media) ?? {};
  const tracks = listOf<Row>(chosen(media.Part)?.Stream);
  const trackOf = (type: number) => chosen(tracks.filter(({ streamType }) => streamType === type));
  const [video, audio] = [trackOf(VIDEO), trackOf(AUDIO)];
  const subtitle = tracks.find(({ streamType, selected }) => streamType === SUBTITLE && selected);
  const converts =
    [work?.videoDecision, work?.audioDecision].includes('transcode') || work?.subtitleDecision === 'burn';
  const paused = player!.state === 'paused';
  const isLive = item.live === '1' || item.live === true || item.live === 1;
  const kilobits = Number(session?.bandwidth) || Number(media.bitrate);
  return {
    id: String(session?.id ?? item.sessionKey),
    ...nameOf(item),
    link: page(item.key),
    type: isLive ? 'live' : (types[item.type] ?? 'other'),
    user: user?.title || undefined,
    device: player!.title || player!.device || player!.product || undefined,
    screen: screenOf(player!.product, player!.platform, player!.device, player!.title),
    paused,
    position: Number(item.viewOffset) >= 0 ? Number(item.viewOffset) : undefined,
    length: Number(item.duration) > 0 ? Number(item.duration) : undefined,
    quality: video ? qualityOf(media) : musicQuality(audio?.codec ?? media.audioCodec, audio?.bitrate ?? media.bitrate),
    method: converts ? 'transcoding' : 'direct',
    reason: converts ? reasonOf(work!) : undefined,
    bandwidth: !paused && kilobits > 0 ? (kilobits * 1000) / 8 : undefined,
    video: videoText(video?.codec ?? media.videoCodec, rangeOf(video)),
    audio: audioText(audio?.codec ?? media.audioCodec, audio?.channels ?? media.audioChannels),
    subtitles: subtitle ? (subtitle.language ?? 'On') : undefined,
    session: item.sessionKey ? `${server}/${item.sessionKey}` : undefined,
    cannot: session?.id ? [] : ['stop'],
  };
}

export const sessionsOf = async (lab: Any) => listOf<Row>((await read(lab, '/status/sessions')).Metadata);

export async function collectStreams(lab: Any): Promise<Draft<typeof stream>[]> {
  const [sessions, { server, item }] = await Promise.all([sessionsOf(lab), pagesOf(lab)]);
  return sessions.map((session) => streamOf(session, server, item));
}

export async function stopStream(lab: Any, sessionId: string, message?: string): Promise<void> {
  await ask(lab, '/status/sessions/terminate', { sessionId, reason: message || 'Stopped' }).catch((error: unknown) => {
    if (error instanceof HttpError && [401, 403].includes(error.status))
      throw new Error('Stopping a stream needs Plex Pass on this server');
    throw error;
  });
}
