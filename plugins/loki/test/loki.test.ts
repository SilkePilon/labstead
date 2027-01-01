import { series as inTurn, openPlugin, reply, type TestPlugin } from '@labstead/kit/test';
import type { LogLine, LogQuery } from '@labstead/sdk';
import { expect, it } from 'vitest';
import { matchApps, queryOf, type Shown } from '../src/match.ts';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:3100' };
const SERIES = 'GET /loki/api/v1/series';
const RANGE = 'GET /loki/api/v1/query_range';
const streams = [
  { container: 'shop-web-1', compose_project: 'shop', service_name: 'shop-web-1' },
  { container: 'shop-cache-1', compose_project: 'shop', service_name: 'shop-cache-1' },
  { service_name: 'router', job: 'varlogs' },
];
const from = [{ plugin: 'x', connection: 'c', id: 'x' }];
const seen = {
  app: [
    { kind: 'app', id: 'shop', name: 'Shop', space: 'shop', from },
    { kind: 'app', id: 'router', name: 'Router', from },
    { kind: 'app', id: 'other', name: 'Other', from },
  ],
  part: [
    { kind: 'part', id: 'p1', name: 'shop-web-1', app: 'shop', from },
    { kind: 'part', id: 'p2', name: 'shop-cache-1', app: 'shop', from },
  ],
};
const at = (second: number) => `${Date.UTC(2027, 0, 1, 10, 0, second)}000123`;
const result = (...list: [stream: object, ...values: [string, string][]][]) => ({
  status: 'success',
  data: { resultType: 'streams', result: list.map(([stream, ...values]) => ({ stream, values })) },
});
const open = (more = {}) =>
  openPlugin(folder, {
    answers: {
      'GET /loki/api/v1/status/buildinfo': { version: '3.7.11', goVersion: '' },
      [SERIES]: { status: 'success', data: streams },
      [RANGE]: result(),
      ...more,
    },
    fields,
    seen,
  });
const read = async (plugin: TestPlugin, id: string, query: LogQuery, most = 10): Promise<LogLine[]> => {
  const lines: AsyncIterable<LogLine> = await plugin.call('logs.read', { item: { kind: 'app', id }, query });
  const found: LogLine[] = [];
  for await (const line of lines) {
    found.push(line);
    if (found.length === most) break;
  }
  return found;
};

it('adds logs to apps that exist, and makes none of its own', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '3.7.11', about: '3 log streams' });
  const { items } = await plugin.stage.collect('sources');
  expect(items.app).toEqual([{ id: 'shop' }, { id: 'router' }]);
});

it('reads the lines of all containers in order', async () => {
  const asked: Record<string, unknown>[] = [];
  await using plugin = await open({
    [RANGE]: ({ query }: { query: Record<string, unknown> }) => {
      asked.push(query);
      return result(
        [{ container: 'shop-web-1' }, [at(3), 'three'], [at(1), 'one']],
        [{ container: 'shop-cache-1' }, [at(2), 'two']],
      );
    },
  });
  const lines = await read(plugin, 'shop', { lines: 10, search: 'a.b' });
  expect(lines).toEqual([
    { time: Date.UTC(2027, 0, 1, 10, 0, 1), text: 'one', from: 'shop-web-1' },
    { time: Date.UTC(2027, 0, 1, 10, 0, 2), text: 'two', from: 'shop-cache-1' },
    { time: Date.UTC(2027, 0, 1, 10, 0, 3), text: 'three', from: 'shop-web-1' },
  ]);
  expect(asked[0]).toMatchObject({
    query: '{container=~"shop-cache-1|shop-web-1",compose_project="shop"} |~ "(?i)a\\\\.b"',
    direction: 'backward',
    limit: 10,
  });
});

it('follows from the last line without repeating it', async () => {
  const starts: unknown[] = [];
  const answers = inTurn(
    result([{ service_name: 'router' }, [at(1), 'one']]),
    result(),
    result([{ service_name: 'router' }, [at(2), 'two']]),
  );
  await using plugin = await open({
    [RANGE]: ({ query }: { query: Record<string, unknown> }) => {
      starts.push(query.start);
      return answers.answers.length > 1 ? answers.answers.shift() : answers.answers[0];
    },
  });
  const lines = await read(plugin, 'router', { follow: true }, 2);
  expect(lines.map(({ text }) => text)).toEqual(['one', 'two']);
  expect(starts.slice(1, 3)).toEqual([at(1).replace(/3$/, '4'), at(1).replace(/3$/, '4')]);
}, 15_000);

it('says when there is nothing', async () => {
  await using plugin = await open({ [SERIES]: { status: 'success' } });
  expect((await plugin.stage.collect('sources')).items.app).toEqual([]);
  await expect(read(plugin, 'other', {})).rejects.toThrow('Loki has no logs of this app');
});

it('never mixes up apps with the same container name', () => {
  const app = (id: string, space: string | undefined, ...parts: string[]): Shown => ({
    id,
    name: id,
    ...(space && { space }),
    parts,
  });
  const two = [app('a', 'one', 'web'), app('b', 'two', 'web')];
  const found = matchApps(two, [
    { container: 'web', compose_project: 'one' },
    { container: 'web', compose_project: 'two' },
  ]);
  expect([...found.values()].map((choice) => queryOf(choice))).toEqual([
    '{container=~"web",compose_project="one"}',
    '{container=~"web",compose_project="two"}',
  ]);
  expect(matchApps(two, [{ container: 'web' }]).size).toBe(0);
  expect(matchApps([app('c', 'x', 'api-7d9f')], [{ namespace: 'x', pod: 'api-7d9f' }]).get('c')).toEqual({
    label: 'pod',
    values: ['api-7d9f'],
    space: ['namespace', 'x'],
  });
  expect(matchApps([app('d', undefined, '/plex')], [{ container_name: '/plex' }]).size).toBe(1);
});

it('says what is wrong', async () => {
  const info = 'GET /loki/api/v1/status/buildinfo';
  await using locked = await open({ [info]: reply(401) });
  await expect(locked.test()).rejects.toMatchObject({ code: 'login' });
  await using other = await open({ [info]: '<html></html>' });
  await expect(other.test()).rejects.toThrow('There is no Loki at this address');
});
