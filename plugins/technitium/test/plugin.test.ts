import { type Answers, fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:5380', token: 'test' };
const recorded = await fixture(new URL('fixtures/v15.json', import.meta.url));
const open = (answers: Answers = {}) => openPlugin(folder, { answers: { ...recorded, ...answers }, fields });
const ready = async (answers: Answers = {}) => {
  const plugin = await open(answers);
  await plugin.collect('status');
  return plugin;
};
const ok = (response: object = {}) => ({ status: 'ok', response });
const HOUR = 3_600_000;
const chart = (times: number[], queries: number[], blocked: number[]) =>
  ok({
    stats: { totalClients: 1, blockListZones: 5, blockedZones: 1 },
    mainChartData: {
      labels: times.map((time) => new Date(time).toISOString()),
      datasets: [
        { label: 'Total', data: queries },
        { label: 'Blocked', data: blocked },
      ],
    },
    topDomains: [],
    topBlockedDomains: [],
    topClients: [],
  });

test('connects and shows what is blocked', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ version: '15.6.2', cannot: [] });
  const { adblock, update } = await plugin.collect();
  expect(adblock).toMatchObject([{ state: 'running', queries: 11, blocked: 6, clients: 1 }]);
  expect(update).toEqual([]);
});

test('counts the hours before and the minutes of the last hour only once', async () => {
  const noon = Math.floor(Date.now() / HOUR) * HOUR;
  const half = noon - HOUR / 2;
  await using plugin = await open({
    'GET /api/dashboard/stats/get?type=LastDay&utc=true': chart([noon - 2 * HOUR, noon - HOUR], [100, 50], [10, 5]),
    'GET /api/dashboard/stats/get?type=LastHour&utc=true': chart([half, half + 60_000, noon], [20, 10, 3], [1, 1, 1]),
  });
  expect((await plugin.collect('status')).adblock).toMatchObject([{ queries: 153, blocked: 16 }]);
});

test('pauses, tells until when, and resumes', async () => {
  const until = new Date(Date.now() + 120_000).toISOString();
  await using plugin = await ready({
    'GET /api/settings/get': ok({ enableBlocking: false, temporaryDisableBlockingTill: until }),
    'GET /api/settings/temporaryDisableBlocking': ok(),
    'GET /api/settings/set': ok(),
  });
  await plugin.act('pause', 'technitium', { time: 300_000 });
  await plugin.act('pause', 'technitium', {});
  await plugin.act('resume', 'technitium');
  const sent = plugin.sent.filter(({ path }) => /settings\/(set|temp)/.test(path!)).map(({ query }) => query);
  expect(sent).toEqual([{ minutes: 5 }, { enableBlocking: false }, { enableBlocking: true }]);
  const { adblock } = await plugin.collect('status');
  expect(adblock).toMatchObject([{ state: 'stopped', pausedUntil: Date.parse(until) }]);
});

test('changes rules, updates lists and clears the cache', async () => {
  const paths = ['blocked/delete', 'allowed/add', 'allowed/delete', 'blocked/add', 'settings/forceUpdateBlockLists'];
  await using plugin = await ready(
    Object.fromEntries([...paths, 'cache/flush'].map((path) => [`GET /api/${path}`, ok()])),
  );
  await plugin.act('allowDomain', 'technitium', { domain: 'ads.example.com' });
  await plugin.act('blockDomain', 'technitium', { domain: 'ads.example.com' });
  await plugin.act('refresh', 'technitium');
  await plugin.act('flush', 'technitium');
  const sent = plugin.sent.map(({ path }) => path!.slice(5)).filter((path) => [...paths, 'cache/flush'].includes(path));
  expect(sent).toEqual([...paths, 'cache/flush']);
});

test('tells why a domain is blocked', async () => {
  const blocked = (text: string) => ({
    Options: [{ Code: 'EXTENDED_DNS_ERROR', Data: { InfoCode: 'Blocked', ExtraText: text } }],
  });
  await using plugin = await ready({
    'GET /api/dnsClient/resolve': ok({
      result: {
        EDNS: blocked('source=block-list-zone; blockListUrl=https://lists.example.com/a?b=c; domain=example.net'),
      },
    }),
  });
  const ask = () => plugin.ask('why', 'technitium', { domain: 'ads.example.net' });
  expect(await ask()).toEqual({
    domain: 'ads.example.net',
    blocked: true,
    reason: 'On a block list',
    list: 'https://lists.example.com/a?b=c',
    rule: 'example.net',
  });
  plugin.answer('GET /api/dnsClient/resolve', ok({ result: { RCODE: 'NoError' } }));
  expect(await ask()).toMatchObject({ blocked: false });
});

test('lists domains and devices', async () => {
  await using plugin = await ready();
  expect(await plugin.ask('domains', 'technitium')).toEqual([
    { domain: 'ads.example.net', queries: 6, blocked: true },
    { domain: 'example.com', queries: 3, blocked: false },
  ]);
  expect(await plugin.ask('clients', 'technitium')).toMatchObject([{ name: 'localhost', queries: 11 }]);
});

test('sends the token the old way to an old version', async () => {
  const answer =
    (response: object) =>
    ({ query }: { query?: Record<string, unknown> }) =>
      query?.token ? ok(response) : { status: 'invalid-token' };
  const may = { canView: true, canModify: false, canDelete: false };
  const permissions = { Dashboard: may, Settings: may, Allowed: may, Blocked: may, Cache: may };
  await using plugin = await open({ 'GET /api/user/session/get': answer({ info: { version: '13.6', permissions } }) });
  const tested = (await plugin.test()) as { version?: string; cannot?: string[] };
  expect(tested).toMatchObject({ version: '13.6' });
  expect(tested.cannot).toEqual(['pause', 'resume', 'refresh', 'allowDomain', 'blockDomain', 'flush']);
});

test('works for a user that may not see the settings', async () => {
  await using plugin = await open({
    'GET /api/settings/get': { status: 'error', errorMessage: 'Access was denied.' },
  });
  expect((await plugin.collect('status')).adblock).toMatchObject([{ state: 'running' }]);
});

test('says what is wrong with the connection', async () => {
  await using plugin = await open({ 'GET /api/user/session/get': { status: 'invalid-token' } });
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.answer('GET /api/user/session/get', '<html></html>');
  await expect(plugin.test()).rejects.toThrow('There is no Technitium DNS Server at this address');
  plugin.break(reply(502));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'service' });
});
