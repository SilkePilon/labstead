import type { Draft, stream } from '@labstead/sdk';
import { type Any, listOf, pageAt, type Row, timeOf } from '../_media/api.ts';
import {
  audioCodec,
  audioText,
  musicQuality,
  placeOf,
  resolutionOf,
  screenOf,
  videoCodec,
  videoText,
} from '../_media/words.ts';
import type { Product } from './product.ts';

const RECENT = 960;
const MOST_DRIFT = 30_000;
const TICKS = 10_000;

const types: Record<string, Draft<typeof stream>['type']> = {
  Movie: 'movie',
  Episode: 'series',
  Audio: 'music',
  MusicVideo: 'music',
  AudioBook: 'audiobook',
  Book: 'book',
  TvChannel: 'live',
  LiveTvChannel: 'live',
  Program: 'live',
  LiveTvProgram: 'live',
};

const reasons: Record<string, string> = {
  ContainerNotSupported: 'File type not supported by the device',
  VideoCodecNotSupported: 'Video format not supported by the device',
  VideoCodecTagNotSupported: 'Video format not supported by the device',
  VideoProfileNotSupported: 'Video format not supported by the device',
  VideoLevelNotSupported: 'Video format not supported by the device',
  VideoRangeTypeNotSupported: 'HDR not supported by the device',
  VideoRangeNotSupported: 'HDR not supported by the device',
  VideoResolutionNotSupported: 'Resolution not supported by the device',
  VideoBitDepthNotSupported: 'Color depth not supported by the device',
  VideoFramerateNotSupported: 'Frame rate not supported by the device',
  RefFramesNotSupported: 'Video format not supported by the device',
  AnamorphicVideoNotSupported: 'Video format not supported by the device',
  InterlacedVideoNotSupported: 'Interlaced video not supported by the device',
  VideoRotationNotSupported: 'Rotated video not supported by the device',
  AudioCodecNotSupported: 'Audio format not supported by the device',
  AudioProfileNotSupported: 'Audio format not supported by the device',
  AudioChannelsNotSupported: 'Number of audio channels not supported by the device',
  AudioSampleRateNotSupported: 'Audio format not supported by the device',
  AudioBitDepthNotSupported: 'Audio format not supported by the device',
  SecondaryAudioNotSupported: 'Second audio track not supported by the device',
  AudioIsExternal: 'Audio is in a separate file',
  ExternalAudioNotSupported: 'Audio is in a separate file',
  SubtitleContentOptionsEnabled: 'Subtitles are put into the video',
  SubtitleCodecNotSupported: 'Subtitles not supported by the device',
  ContainerBitrateExceedsLimit: 'Bandwidth limit of the device',
  VideoBitrateNotSupported: 'Bandwidth limit of the device',
  AudioBitrateNotSupported: 'Bandwidth limit of the device',
  StreamCountExceedsLimit: 'Too many tracks for the device',
  DirectPlayError: 'Direct play failed',
};
const weight = [/Bitrate/, /^Video|^Interlaced|^Anamorphic/, /^Subtitle/, /Audio/];
const weightOf = (reason: string) => {
  const place = weight.findIndex((pattern) => pattern.test(reason));
  return place < 0 ? weight.length : place;
};
export const reasonOf = (found: string[]) => {
  const [first] = found.filter((reason) => reasons[reason]).sort((a, b) => weightOf(a) - weightOf(b));
  return first && reasons[first];
};

const trackOf = (tracks: Row[], type: string, index: unknown) => {
  const same = tracks.filter((track) => track.Type === type);
  const chosen = same.find((track) => track.Index === index);
  if (chosen || type === 'Subtitle') return chosen;
  return same.find((track) => track.IsDefault) ?? same[0];
};

const titleOf = (item: Row): Pick<Draft<typeof stream>, 'name' | 'note'> => {
  if (item.Type === 'Episode')
    return { name: item.SeriesName ?? item.Name, note: placeOf(item.ParentIndexNumber, item.IndexNumber) ?? item.Name };
  if (item.Type === 'Audio') {
    const artist = item.AlbumArtist ?? listOf<string>(item.Artists)[0];
    return { name: item.Name, note: [item.Album, artist].filter(Boolean).join(', ') || undefined };
  }
  return { name: item.Name, note: item.CurrentProgram?.Name ?? undefined };
};

const positionOf = (session: Row, paused: boolean) => {
  const ticks = Number(session.PlayState?.PositionTicks);
  if (!(ticks >= 0)) return undefined;
  const checked = paused ? undefined : timeOf(session.LastPlaybackCheckIn ?? session.LastActivityDate);
  const drift = checked ? Math.min(MOST_DRIFT, Math.max(0, Date.now() - checked)) : 0;
  return Math.round(ticks / TICKS + drift);
};

function streamOf(session: Row, page: (id: string, server: string) => string): Draft<typeof stream> {
  const { PlayState: state = {}, NowPlayingItem: item, TranscodingInfo: info } = session as Record<string, Row>;
  const paused = Boolean(state!.IsPaused);
  const tracks = listOf<Row>(item!.MediaStreams);
  const video = trackOf(tracks, 'Video', undefined);
  const audio = trackOf(tracks, 'Audio', state!.AudioStreamIndex);
  const subtitle = trackOf(tracks, 'Subtitle', state!.SubtitleStreamIndex);
  const isCopied = info?.IsAudioDirect !== false && (!video || info?.IsVideoDirect !== false);
  const converts = info ? !isCopied : state!.PlayMethod === 'Transcode';
  const picture = converts && video && info?.IsVideoDirect === false ? info : undefined;
  const sound = converts && info?.IsAudioDirect === false ? info : undefined;
  const direct = Number(video?.BitRate ?? 0) + Number(audio?.BitRate ?? 0);
  const bits = converts ? Number(info?.Bitrate) || direct : direct || Number(item!.Bitrate);
  const people = [session.UserName, ...listOf<Row>(session.AdditionalUsers).map(({ UserName }) => UserName)];
  const length = Number(item!.RunTimeTicks) / TICKS;
  const position = positionOf(session, paused);
  const range = [video?.VideoRangeType, video?.VideoRange, video?.ExtendedVideoType].filter(Boolean).join(' ');
  return {
    id: session.Id,
    ...titleOf(item!),
    link: page(item!.Id, session.ServerId ?? item!.ServerId),
    type: types[item!.Type] ?? 'other',
    user: people.filter(Boolean).join(', ') || undefined,
    device: session.DeviceName || session.Client || undefined,
    screen: screenOf(session.DeviceType, session.Client, session.DeviceName),
    paused,
    position: length > 0 && position !== undefined ? Math.min(position, length) : position,
    length: length > 0 ? length : undefined,
    quality: video
      ? resolutionOf(picture?.Width || video.Width, picture?.Height || video.Height)
      : musicQuality(sound?.AudioCodec ?? audio?.Codec, (Number(sound?.Bitrate ?? audio?.BitRate) || 0) / 1000),
    method: converts ? 'transcoding' : 'direct',
    reason: converts ? reasonOf(listOf<string>(info?.TranscodeReasons)) : undefined,
    bandwidth: !paused && bits > 0 ? bits / 8 : undefined,
    video: picture ? videoCodec(picture.VideoCodec) : videoText(video?.Codec, range),
    audio: sound
      ? [audioCodec(sound.AudioCodec), audioText(undefined, sound.AudioChannels)].filter(Boolean).join(' ')
      : audioText(/^dts-hd/i.test(audio?.Profile ?? '') ? 'dca-ma' : audio?.Codec, audio?.Channels),
    subtitles: subtitle
      ? (subtitle.DisplayLanguage ?? subtitle.LocalizedLanguage ?? subtitle.Language ?? 'On')
      : undefined,
    session: session.ServerId ? `${session.ServerId}/${session.Id}` : undefined,
    cannot: session.SupportsRemoteControl ? [] : ['stop'],
  };
}

const isPlaying = ({ NowPlayingItem: item }: Row) => item && !/^Theme/.test(item.ExtraType ?? '');
export const sessionsOf = async (lab: Any) =>
  (await lab.get<Row[]>('/Sessions', { query: { activeWithinSeconds: RECENT } })).filter(isPlaying);

export const streamsOf = (sessions: Row[], page: (id: string, server: string) => string) =>
  sessions.filter(isPlaying).map((session) => streamOf(session, page));

export async function collectStreams(lab: Any, { pages }: Product): Promise<Draft<typeof stream>[]> {
  return streamsOf(await sessionsOf(lab), (id, server) => pageAt(lab, pages.item(id, server)));
}

export async function stopStream(lab: Any, { message }: Product, id: string, text?: string): Promise<void> {
  const path = `/Sessions/${encodeURIComponent(id)}`;
  if (text) {
    const { query, json } = message(text);
    await lab.post(`${path}/Message`, json, query ? { query } : {});
    await lab.sleep('2s');
  }
  await lab.post(`${path}/Playing/Stop`);
  await lab.sleep('2s');
}
