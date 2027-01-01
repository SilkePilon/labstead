import { fixture, openPlugin, reply, series } from '@labstead/kit/test';
import { describe, expect, test } from 'vitest';

type Row = Record<string, any>;
interface Case {
  plugin: 'navidrome' | 'subsonic';
  file: string;
  name: string;
}
const fields = { address: 'http://192.0.2.10:4533', user: 'admin', password: 'test' };
export const answer = (more: Row) => ({ 'subsonic-response': { status: 'ok', version: '1.16.1', ...more } });
const refusal = (code: number) => ({
  'subsonic-response': { status: 'failed', version: '1.16.1', error: { code, message: 'No' } },
});

export async function openMusic({ plugin, file }: Pick<Case, 'plugin' | 'file'>, answers: Row = {}) {
  const folder = new URL(`../../${plugin}/`, import.meta.url);
  const recorded = await fixture(new URL(`test/fixtures/${file}.json`, folder));
  const kept = Object.entries(recorded).filter(([key]) => !(key.split('?')[0]! in answers));
  return openPlugin(folder, { fields, answers: { ...Object.fromEntries(kept), ...answers } });
}

const entry = (more: Row = {}) => ({
  ...{ id: '1', title: 'Moss', album: 'Moss', artist: 'Aune', duration: 200, bitRate: 900, suffix: 'flac' },
  ...{ username: 'alex', playerId: 1, playerName: 'Feishin', minutesAgo: 1, type: 'music', ...more },
});

export function testMusic(one: Case): void {
  const open = (answers?: Row) => openMusic(one, answers);

  describe(`${one.plugin}, shared behavior`, () => {
    test('shows who listens, and leaves out what ended', async () => {
      await using plugin = await open({
        'GET /rest/getNowPlaying.view': answer({
          nowPlaying: {
            entry: [
              entry(),
              entry({ playerId: 2, state: 'paused', positionMs: 42_000, minutesAgo: 30 }),
              entry({ playerId: 3, minutesAgo: 9 }),
              entry({ playerId: 4, state: 'stopped' }),
              entry({ playerId: 5, transcodedSuffix: 'opus' }),
            ],
          },
        }),
      });
      const { stream } = await plugin.collect('playing');
      expect(stream).toMatchObject([
        { name: 'Moss', note: 'Moss, Aune', user: 'alex', method: 'direct', quality: 'FLAC', bandwidth: 112_500 },
        { paused: true, position: 42_000, length: 200_000 },
        { method: 'transcoding', quality: 'Opus', audio: 'FLAC' },
      ]);
      expect(stream![1]!.bandwidth).toBeUndefined();
    });

    test('scans the library and says what went wrong', async () => {
      const scan = (more: Row) => answer({ scanStatus: { count: 4, ...more } });
      await using plugin = await open({
        'GET /rest/getScanStatus.view': series(
          scan({ scanning: false }),
          scan({ scanning: true }),
          scan({ scanning: false }),
        ),
        'GET /rest/startScan.view': scan({ scanning: true }),
      });
      expect((await plugin.collect('jobs')).job).toMatchObject([{ id: 'scan', state: 'scheduled', enabled: true }]);
      await plugin.act('run', 'job:scan');
      expect(plugin.sent.map(({ path }) => path)).toContain('/rest/startScan.view');
      plugin.answer('GET /rest/startScan.view', refusal(50));
      await expect(plugin.act('run', 'job:scan')).rejects.toMatchObject({ code: 'denied' });
    });

    test('says what is wrong with the connection', async () => {
      await using plugin = await open({ 'GET /rest/ping.view': refusal(40) });
      await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
      plugin.answer('GET /rest/ping.view', '<html></html>');
      await expect(plugin.test()).rejects.toThrow(new RegExp(`There is no ${one.name}`));
      plugin.answer('GET /rest/ping.view', reply(404));
      await expect(plugin.test()).rejects.toThrow(new RegExp(`There is no ${one.name}`));
      plugin.break('timeout');
      await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
    });

    test('works without music', async () => {
      await using plugin = await open({
        'GET /rest/getNowPlaying.view': answer({ nowPlaying: {} }),
        'GET /rest/getAlbumList2.view': answer({ albumList2: {} }),
      });
      expect(await plugin.collect('playing', 'added')).toMatchObject({ stream: [], event: [] });
    });
  });
}
