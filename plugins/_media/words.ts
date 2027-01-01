import type { Draft, stream } from '@labstead/sdk';

const videoNames: Record<string, string> = {
  h264: 'H.264',
  avc: 'H.264',
  h265: 'HEVC',
  hevc: 'HEVC',
  av1: 'AV1',
  vp8: 'VP8',
  vp9: 'VP9',
  mpeg2video: 'MPEG-2',
  mpeg4: 'MPEG-4',
  msmpeg4v3: 'MPEG-4',
  vc1: 'VC-1',
};
const audioNames: Record<string, string> = {
  aac: 'AAC',
  ac3: 'Dolby Digital',
  eac3: 'Dolby Digital+',
  truehd: 'TrueHD',
  dts: 'DTS',
  dca: 'DTS',
  'dca-ma': 'DTS-HD',
  flac: 'FLAC',
  alac: 'ALAC',
  mp3: 'MP3',
  opus: 'Opus',
  vorbis: 'Vorbis',
};
const plain = (codec: string) => (/^pcm/i.test(codec) ? 'PCM' : codec.toUpperCase());

export const videoCodec = (codec: string | null | undefined) =>
  codec ? (videoNames[codec.toLowerCase()] ?? plain(codec)) : undefined;
export const audioCodec = (codec: string | null | undefined) =>
  codec ? (audioNames[codec.toLowerCase()] ?? plain(codec)) : undefined;

export const videoText = (codec: string | null | undefined, range?: string | null) => {
  const name = videoCodec(codec);
  if (!name) return undefined;
  if (/dovi|dolby/i.test(range ?? '')) return `${name}, Dolby Vision`;
  return /hdr|hlg|pq|2084/i.test(range ?? '') ? `${name}, HDR` : name;
};

const layouts: Record<number, string> = { 1: 'mono', 2: 'stereo', 6: '5.1', 7: '6.1', 8: '7.1' };
export const audioText = (codec: string | null | undefined, channels?: number | string | null) => {
  const layout = layouts[Number(channels)];
  return [audioCodec(codec), layout].filter(Boolean).join(' ') || undefined;
};

export const resolutionOf = (width: unknown, height: unknown) => {
  const [wide, high] = [Number(width) || 0, Number(height) || 0];
  if (!wide && !high) return undefined;
  const steps: [width: number, height: number, name: string][] = [
    [7000, 4000, '8K'],
    [3200, 1800, '4K'],
    [2300, 1300, '1440p'],
    [1800, 1000, '1080p'],
    [1200, 700, '720p'],
    [900, 560, '576p'],
  ];
  return steps.find(([w, h]) => wide >= w || high >= h)?.[2] ?? '480p';
};

export const musicQuality = (codec: string | null | undefined, kilobits: unknown) => {
  const name = audioCodec(codec);
  const rate = Math.round(Number(kilobits));
  return /^(FLAC|ALAC|PCM|WAV|DSD.*)$/.test(name ?? '') || !(rate > 0) ? name : [name, rate].filter(Boolean).join(' ');
};

type Screen = NonNullable<Draft<typeof stream>['screen']>;
const screens: [RegExp, Screen][] = [
  [/\b(tv|roku|webos|tizen|shield|bravia|chromecast|fire ?stick|kodi|xbox|playstation|ps[45]|infuse-direct)\b/i, 'tv'],
  [/android ?tv|apple ?tv|google ?tv|smart ?tv|television/i, 'tv'],
  [/ipad|tablet/i, 'tablet'],
  [/iphone|phone|android|ios|mobile|pixel|galaxy/i, 'phone'],
  [/sonos|speaker|homepod|echo|nest|cast audio|mpd|snapcast|squeeze/i, 'speaker'],
  [/chrome|firefox|safari|edge|opera|browser|web/i, 'web'],
  [/windows|mac|linux|desktop|laptop|feishin|supersonic/i, 'laptop'],
];
export const screenOf = (...words: (string | null | undefined)[]): Screen | undefined => {
  const text = words.filter(Boolean).join(' ');
  return text ? (screens.find(([pattern]) => pattern.test(text))?.[1] ?? 'other') : undefined;
};

export const placeOf = (season: unknown, episode: unknown) => {
  const [inSeason, number] = [Number(season), Number(episode)];
  const hasNumber = episode !== null && episode !== undefined && Number.isFinite(number);
  if (season === null || season === undefined || !Number.isFinite(inSeason))
    return hasNumber ? `Episode ${number}` : undefined;
  if (inSeason === 0) return hasNumber ? `Special ${number}` : 'Specials';
  return hasNumber ? `Season ${inSeason}, episode ${number}` : `Season ${inSeason}`;
};

interface Conversion {
  video?: boolean;
  audio?: boolean;
  burns?: boolean;
  from?: string | null;
  to?: string | null;
}
export const whyConverted = ({ video, audio, burns, from, to }: Conversion) => {
  if (burns) return 'Subtitles are put into the video';
  if (video) {
    const [before, after] = [videoCodec(from), videoCodec(to)];
    return before && after && before !== after
      ? `${before} video is converted to ${after}`
      : 'Lower quality or limited bandwidth';
  }
  return audio ? 'Audio format not supported by the device' : undefined;
};
