import type { Draft, event, job, stream } from '@labstead/sdk';
import { type Any, listOf, type Row, timeOf } from '../_media/api.ts';
import { musicQuality, screenOf } from '../_media/words.ts';
import { rest } from './api.ts';

const MINUTE = 60_000;
const SCAN = 'scan';

export interface Pages {
  home: string;
  album: (id: string) => string;
}

const isOver = ({ minutesAgo, duration, state }: Row) =>
  state === undefined && Number(duration) > 0 && Number(minutesAgo) * MINUTE > Number(duration) * 1000 + MINUTE;

export async function collectPlaying(lab: Any, pages: Pages): Promise<Draft<typeof stream>[]> {
  const { nowPlaying } = await rest(lab, 'getNowPlaying.view');
  return listOf<Row>(nowPlaying?.entry)
    .filter((entry) => entry.state !== 'stopped' && !isOver(entry))
    .map((entry) => {
      const converted = entry.transcodedSuffix && entry.transcodedSuffix !== entry.suffix;
      const paused = entry.state === 'paused';
      const kilobits = Number(entry.bitRate);
      return {
        id: [entry.username, entry.playerId ?? entry.playerName, entry.playerName].filter(Boolean).join('-'),
        name: entry.title,
        note: [entry.album, entry.artist].filter(Boolean).join(', ') || undefined,
        link: entry.albumId ? pages.album(entry.albumId) : pages.home,
        type: entry.type === 'podcast' || entry.type === 'audiobook' ? 'audiobook' : 'music',
        user: entry.username,
        device: entry.playerName || undefined,
        screen: screenOf(entry.playerName),
        paused,
        position: entry.positionMs,
        length: Number(entry.duration) > 0 ? entry.duration * 1000 : undefined,
        quality: converted ? musicQuality(entry.transcodedSuffix, undefined) : musicQuality(entry.suffix, kilobits),
        method: converted ? 'transcoding' : 'direct',
        bandwidth: !paused && !converted && kilobits > 0 ? (kilobits * 1000) / 8 : undefined,
        audio: musicQuality(entry.suffix, undefined),
      };
    });
}

export async function collectScan(lab: Any, pages: Pages): Promise<Draft<typeof job>[]> {
  const { scanStatus } = await rest(lab, 'getScanStatus.view');
  const { scanning, lastScan, elapsedTime, error } = scanStatus ?? {};
  const lastAt = timeOf(lastScan);
  return [
    {
      id: SCAN,
      name: 'Scan library',
      link: pages.home,
      state: scanning ? 'running' : error ? 'failed' : lastAt ? 'succeeded' : 'scheduled',
      enabled: true,
      lastAt,
      took: !scanning && Number(elapsedTime) > 0 ? elapsedTime / 1e6 : undefined,
      problem: error || undefined,
      cannot: scanning ? ['run'] : [],
    },
  ];
}

export async function runScan(lab: Any): Promise<void> {
  await rest(lab, 'startScan.view');
  lab.refresh('jobs');
  for (let round = 0; ; round++) {
    await lab.sleep(round < 10 ? '1s' : '5s');
    const { scanStatus } = await rest(lab, 'getScanStatus.view');
    if (!scanStatus?.scanning) {
      if (scanStatus?.error) throw new Error(scanStatus.error);
      return;
    }
    if (scanStatus.count > 0) lab.step(`${scanStatus.count} songs`);
  }
}

export async function collectAdded(lab: Any, pages: Pages): Promise<Draft<typeof event>[]> {
  const { albumList2 } = await rest(lab, 'getAlbumList2.view', { type: 'newest', size: 20 });
  return listOf<Row>(albumList2?.album).flatMap(({ id, name, artist, created }) => {
    const at = timeOf(created);
    if (!at) return [];
    return [
      {
        id: `added-${id}`,
        name: [name, artist].filter(Boolean).join(', '),
        link: pages.album(id),
        ...{ at, type: 'other' as const, reason: 'Added to the library', level: 'info' as const },
      },
    ];
  });
}

export const countUsers = async (lab: Any) =>
  listOf<Row>((await rest(lab, 'getUsers.view').catch(() => ({ users: undefined }))).users?.user).length;
