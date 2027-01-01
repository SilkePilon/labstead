import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { describe, expect, test } from 'vitest';

type Row = Record<string, any>;
export interface Case {
  plugin: string;
  api: '/api/v3' | '/api/v1';
  version: string;
  list: string;
  folder: string;
  stuck: { id: string; name: string; search: string; ids: string };
  skip: { path: string; ids: string };
  played: string;
}

const DAY = 86_400_000;
const fields = { address: 'http://192.0.2.10:8080/media/', key: 'test' };
const from = [{ plugin: 'player', connection: 'player', id: 'one' }];

export async function openArr({ plugin, api }: Pick<Case, 'plugin' | 'api'>, more: Row = {}) {
  const folder = new URL(`../../${plugin}/`, import.meta.url);
  const answers = await fixture(new URL(`test/fixtures/${plugin}.json`, folder));
  const { answers: other = {}, ...options } = more;
  return openPlugin(folder, {
    fields,
    answers: {
      ...answers,
      [`DELETE ${api}/queue/bulk`]: {},
      [`POST ${api}/command`]: { id: 1, status: 'queued' },
      [`POST ${api}/release`]: {},
      ...other,
    },
    ...options,
  });
}

export function testArr(one: Case): void {
  const { plugin: id, api } = one;
  const open = (more?: Row) => openArr(one, more);

  describe(`${id}, shared behavior`, () => {
    test('connects and shows the library', async () => {
      await using plugin = await open();
      expect(await plugin.test()).toMatchObject({ version: one.version });
      const { folder, stat } = await plugin.collect('library', 'wanted');
      expect(folder).toMatchObject([{ type: one.folder }]);
      expect(stat!.map(({ id: key }) => key)).toContain('missing');
      for (const { value } of stat!) expect(value).toBeGreaterThanOrEqual(0);
    });

    test('shows a stalled download, and searches another one', async () => {
      await using plugin = await open();
      const { download } = await plugin.collect('queue');
      const stuck = download!.find((item) => item.id === one.stuck.id);
      expect(stuck).toMatchObject({ name: one.stuck.name, progress: expect.any(Number) });
      expect(stuck!.link).toBe('http://192.0.2.10:8080/media/activity/queue');
      await plugin.act('replace', one.stuck.id);
      expect(plugin.changes).toMatchObject([
        {
          method: 'DELETE',
          query: { removeFromClient: true, blocklist: true, skipRedownload: true },
          body: { ids: [expect.any(Number)] },
        },
        { method: 'POST', body: { name: one.stuck.search, [one.stuck.ids]: [expect.any(Number)] } },
      ]);
    });

    test('leaves a download to the client that shows it, unless it needs help', async () => {
      const shown = { kind: 'download', name: 'x', from: [{ ...from[0], id: one.stuck.id.toUpperCase() }] };
      await using plugin = await open({ seen: { download: [shown] } });
      const before = await plugin.collect('queue');
      const needsHelp = before.download!.filter(({ problem }) => problem !== undefined);
      const others = before.download!.filter((item) => item.from?.[0]?.plugin !== 'player');
      expect(others.every((item) => item.problem !== undefined || item.id !== one.stuck.id)).toBe(true);
      expect(needsHelp.length).toBeLessThanOrEqual(others.length);
    });

    test('removes and blocks a download', async () => {
      await using plugin = await open();
      await plugin.collect('queue');
      await plugin.act('remove', `download:${one.stuck.id}`, { files: false });
      await plugin.act('block', one.stuck.id);
      expect(plugin.changes.map(({ query }) => query)).toMatchObject([
        { removeFromClient: false, blocklist: false },
        { removeFromClient: true, blocklist: true },
      ]);
    });

    test('offers the version that is available and adds it', async () => {
      const release = {
        guid: 'http://192.0.2.9/1',
        indexerId: 4,
        title: 'Other',
        approved: false,
        downloadAllowed: true,
        rejections: ['WEBDL-720p is not wanted in profile'],
        quality: { quality: { name: 'WEBDL-720p', resolution: 720 } },
      };
      const wrong = { ...release, guid: 'wrong', rejections: ['Unknown name'], quality: undefined };
      await using plugin = await open({ answers: { [`GET ${api}/release`]: [wrong, release] } });
      const { missing } = await plugin.collect('wanted');
      const { id: key, cannot } = missing![0]!;
      expect(cannot).toEqual(['accept']);
      expect((await plugin.act('search', key)).notes).toEqual(['Only 720p available']);
      expect((await plugin.collect('wanted')).missing![0]).toMatchObject({ reason: 'Only 720p available', cannot: [] });
      await plugin.act('accept', `missing:${key}`);
      expect(plugin.changes).toMatchObject([
        { path: `${api}/release`, body: { guid: release.guid, indexerId: release.indexerId } },
      ]);
      expect((await plugin.collect('wanted')).missing![0]!.cannot).toEqual(['accept']);
    });

    test('adds the best approved release, and continues in the service when the indexers are slow', async () => {
      const approved = (weight: number) => ({
        guid: `${weight}`,
        indexerId: 1,
        title: `Release ${weight}`,
        approved: true,
        qualityWeight: weight,
      });
      await using plugin = await open({ answers: { [`GET ${api}/release`]: [approved(1), approved(9), approved(5)] } });
      const { missing } = await plugin.collect('wanted');
      const { id: key } = missing![0]!;
      expect((await plugin.act('search', key)).notes).toEqual(['Added Release 9']);
      plugin.answer(`GET ${api}/release`, () => {
        throw Object.assign(new Error('late'), { name: 'HostError', code: 'timeout' });
      });
      await plugin.act('search', key);
      expect(plugin.changes.at(-1)).toMatchObject({ path: `${api}/command`, body: { name: one.stuck.search } });
    });

    test('skips a missing item', async () => {
      await using plugin = await open({ answers: { [`PUT ${api}${one.skip.path}`]: {} } });
      const { missing } = await plugin.collect('wanted');
      await plugin.act('skip', `missing:${missing![0]!.id}`);
      expect(plugin.changes).toMatchObject([
        { method: 'PUT', body: { [one.skip.ids]: [Number(missing![0]!.id)], monitored: false } },
      ]);
    });

    test('calls something unused when nobody played it for a long time', async () => {
      const sized = await recordedList(one);
      const old = new Date(Date.now() - 900 * DAY).toISOString();
      const rows = sized.map((row) => ({
        ...row,
        added: old,
        previousAiring: old,
        movieFile: undefined,
        sizeOnDisk: 5e9,
        statistics: { ...row.statistics, sizeOnDisk: 5e9 },
      }));
      const largest = [{ name: one.played, size: 1, usedAt: Date.now() - 800 * DAY }];
      await using plugin = await open({
        answers: { [`GET ${api}${one.list}`]: rows },
        seen: { folder: [{ kind: 'folder', id: 'p', name: 'P', type: one.folder, size: 1, from, largest }] },
      });
      const { folder, unused } = await plugin.collect('library');
      const mine = folder!.find((item) => item.path !== undefined);
      expect(mine!.largest).toContainEqual(expect.objectContaining({ name: one.played, unused: 'unplayed' }));
      expect(unused).toMatchObject([{ id: 'unplayed', items: 1, size: 5e9, reason: 'Not played in 12 months' }]);
    });

    test('says what is wrong with the connection', async () => {
      await using plugin = await open();
      plugin.break(reply(401));
      await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
      plugin.break(reply(404));
      await expect(plugin.test()).rejects.toThrow(/Check the address and the version/);
      plugin.break('timeout');
      await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
      plugin.break(undefined);
      plugin.answer(`GET ${api}/system/status`, '<html></html>');
      await expect(plugin.test()).rejects.toThrow(/at this address/);
      plugin.answer(`GET ${api}/system/status`, { appName: 'Otherarr', version: '1.0' });
      await expect(plugin.test()).rejects.toThrow(/This is Otherarr/);
    });

    test('works without anything in it, and refuses half an answer', async () => {
      const none = { page: 1, totalRecords: 0, records: [] };
      await using plugin = await open({
        answers: Object.fromEntries([
          ...['/queue', '/wanted/missing', '/wanted/cutoff', '/history'].map((path) => [`GET ${api}${path}`, none]),
          ...[one.list, '/calendar', '/health'].map((path) => [`GET ${api}${path}`, []]),
        ]),
      });
      const found = await plugin.collect();
      expect(found).toMatchObject({ download: [], missing: [], release: [], folder: [], unused: [], issue: [] });
      plugin.answer(`GET ${api}${one.list}`, '[{"id":1,"title":"Ha');
      await expect(plugin.collect('library')).rejects.toMatchObject({ code: 'answer' });
    });
  });
}

async function recordedList({ plugin, api, list }: Case): Promise<Row[]> {
  const answers = await fixture(new URL(`../../${plugin}/test/fixtures/${plugin}.json`, import.meta.url));
  const found = answers[`GET ${api}${list}`] as { body?: Row[] } | Row[];
  return Array.isArray(found) ? found : (found.body ?? []);
}
