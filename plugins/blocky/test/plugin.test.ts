import { type Answers, fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:4000' };
const recorded = await fixture(new URL('fixtures/v0.39.json', import.meta.url));
const open = (answers: Answers = {}) => openPlugin(folder, { answers: { ...recorded, ...answers }, fields });
const ready = async (answers: Answers = {}) => {
  const plugin = await open(answers);
  await plugin.collect();
  return plugin;
};
const metrics = `# HELP blocky_query_total Number of total queries
blocky_build_info{build_time="20260101",version="v0.28"} 1
blocky_denylist_cache_entries{group="ads"} 2000
blocky_denylist_cache_entries{group="more"} 30
blocky_query_total{client="192.0.2.4",type="A"} 1.2e+03
blocky_query_total{client="192.0.2.5",type="AAAA"} 300
blocky_response_total{reason="BLOCKED (ads)",response_code="NOERROR",response_type="BLOCKED"} 400
blocky_response_total{reason="CACHED",response_code="NOERROR",response_type="CACHED"} 1100
go_goroutines 12
`;

test('connects and shows what is blocked', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ name: 'Blocky', version: '0.39.0' });
  const { adblock } = await plugin.collect();
  expect(adblock).toMatchObject([{ state: 'running', queries: 9, blocked: 7, listed: 2 }]);
});

test('reads the metrics when statistics are off or not there yet', async () => {
  await using plugin = await open({ 'GET /api/stats': reply(503, 'statistics are disabled'), 'GET /metrics': metrics });
  await plugin.test();
  expect((await plugin.collect()).adblock).toMatchObject([{ queries: 1500, blocked: 400, listed: 2030 }]);
  await expect(plugin.ask('domains', 'blocky')).rejects.toThrow('Turn on statistics');
  plugin.answer('GET /metrics', reply(404));
  await expect(plugin.test()).rejects.toThrow('Turn on statistics or prometheus');
});

test('pauses, tells until when, and resumes', async () => {
  await using plugin = await ready({
    'GET /api/blocking/status': { enabled: false, autoEnableInSec: 120 },
    'GET /api/blocking/disable': '',
    'GET /api/blocking/enable': '',
  });
  await plugin.act('pause', 'blocky', { time: 300_000 });
  await plugin.act('pause', 'blocky', {});
  await plugin.act('resume', 'blocky');
  const sent = plugin.sent.filter(({ path }) => /able$/.test(path!));
  expect(sent.map(({ path, query }) => [path, query?.duration])).toEqual([
    ['/api/blocking/disable', '300s'],
    ['/api/blocking/disable', undefined],
    ['/api/blocking/enable', undefined],
  ]);
  const { adblock } = await plugin.collect();
  expect(adblock![0].state).toBe('stopped');
  expect(adblock![0].pausedUntil).toBeGreaterThan(Date.now() + 60_000);
});

test('updates the lists and clears the cache', async () => {
  await using plugin = await ready({ 'POST /api/lists/refresh': '', 'POST /api/cache/flush': '' });
  await plugin.act('refresh', 'blocky');
  await plugin.act('flush', 'blocky');
  expect(plugin.changes.map(({ path }) => path)).toEqual(['/api/lists/refresh', '/api/cache/flush']);
});

test('tells why a domain is blocked', async () => {
  await using plugin = await ready({
    'POST /api/query': { responseType: 'BLOCKED', reason: 'BLOCKED (ads: ads.example.com)' },
  });
  const ask = () => plugin.ask('why', 'blocky', { domain: 'ads.example.com' });
  expect(await ask()).toMatchObject({ blocked: true, list: 'ads', rule: 'ads.example.com' });
  plugin.answer('POST /api/query', { responseType: 'CUSTOMDNS', reason: 'CUSTOM DNS' });
  expect(await ask()).toMatchObject({ blocked: false, reason: 'Has an own answer' });
});

test('says what is wrong with the connection', async () => {
  await using plugin = await open({ 'GET /api/blocking/status': '<html></html>' });
  await expect(plugin.test()).rejects.toThrow('There is no Blocky at this address');
  plugin.break('refused');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'refused' });
});
