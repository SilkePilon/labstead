import { type Answers, fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:3000', user: 'alex', password: 'test' };
const recorded = await fixture(new URL('fixtures/v1.json', import.meta.url));
const open = (answers: Answers = {}) => openPlugin(folder, { answers: { ...recorded, ...answers }, fields });
const ready = async (answers: Answers = {}) => {
  const plugin = await open(answers);
  await plugin.collect('status');
  return plugin;
};
const status = { version: 'v0.107.50', running: true, protection_enabled: true, protection_disabled_duration: 0 };
const quiet = { time_units: 'hours', dns_queries: [0], blocked_filtering: [0] };
const lists = (rules: string[] | null = null) => ({
  filters: [{ id: 4, name: 'Ads', enabled: true, rules_count: 10, last_updated: '2027-01-01T03:00:00Z' }],
  user_rules: rules,
});

test('connects and shows what is blocked', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ name: 'AdGuard Home', version: '1.0.3' });
  const { adblock, update } = await plugin.collect();
  expect(adblock).toMatchObject([{ id: 'adguard', state: 'running', clients: 2, listed: 213364 }]);
  expect(adblock![0].queries).toBeGreaterThan(adblock![0].blocked);
  expect(update).toEqual([]);
});

test('works without any query, and when statistics are kept per day', async () => {
  const empty = { top_clients: [], top_queried_domains: [], top_blocked_domains: [] };
  const stats = { ...empty, time_units: 'days', dns_queries: [5, 7], blocked_filtering: [1, 2] };
  await using plugin = await ready({ 'GET /control/stats': stats, 'GET /control/stats?recent=86400000': stats });
  expect((await plugin.collect('status')).adblock).toMatchObject([{ queries: 12, blocked: 3, clients: 0 }]);
  expect(await plugin.ask('domains', 'adguard')).toEqual([]);
});

test('pauses, tells until when, and resumes', async () => {
  await using plugin = await ready({
    'POST /control/protection': 'OK',
    'GET /control/status': { ...status, protection_enabled: false, protection_disabled_duration: 60_000 },
  });
  await plugin.act('pause', 'adguard', { time: 300_000 });
  await plugin.act('pause', 'adguard', {});
  await plugin.act('resume', 'adguard');
  expect(plugin.changes.map(({ body }) => body)).toEqual([
    { enabled: false, duration: 300_000 },
    { enabled: false },
    { enabled: true },
  ]);
  const { adblock } = await plugin.collect('status');
  expect(adblock![0].state).toBe('stopped');
  expect(adblock![0].pausedUntil).toBeGreaterThan(Date.now() + 30_000);
});

test('allows and blocks a domain and keeps the other rules', async () => {
  await using plugin = await ready({
    'GET /control/filtering/status': lists(['! my rules', '||ads.example.com^$important', '||other.example^']),
    'POST /control/filtering/set_rules': 'OK',
  });
  await plugin.act('allowDomain', 'adguard', { domain: 'ads.example.com' });
  expect(plugin.changes.at(-1)!.body).toEqual({
    rules: ['! my rules', '||other.example^', '@@||ads.example.com^$important'],
  });
  plugin.answer('GET /control/filtering/status', lists());
  await plugin.act('blockDomain', 'adguard', { domain: 'ads.example.com' });
  expect(plugin.changes.at(-1)!.body).toEqual({ rules: ['||ads.example.com^$important'] });
});

test('updates the block lists', async () => {
  await using plugin = await ready({ 'POST /control/filtering/refresh': { updated: 2 } });
  expect((await plugin.act('refresh', 'adguard')).notes).toEqual(['2 lists changed']);
});

test('tells why a domain is blocked', async () => {
  const found = (reason: string, id: number) => ({ reason, rules: [{ text: '||x^', filter_list_id: id }] });
  await using plugin = await ready({
    'GET /control/filtering/status': lists(),
    'GET /control/filtering/check_host': found('FilteredBlackList', 4),
  });
  const ask = () => plugin.ask('why', 'adguard', { domain: 'x.example.com' });
  expect(await ask()).toEqual({
    domain: 'x.example.com',
    blocked: true,
    reason: 'On a block list',
    list: 'Ads',
    rule: '||x^',
  });
  plugin.answer('GET /control/filtering/check_host', found('FilteredBlackList', 0));
  expect(await ask()).toMatchObject({ blocked: true, reason: 'Blocked by a rule' });
  plugin.answer('GET /control/filtering/check_host', found('NotFilteredWhiteList', 0));
  expect(await ask()).toMatchObject({ blocked: false, reason: 'Allowed by a rule' });
});

test('names devices that have a name', async () => {
  await using plugin = await ready({
    'GET /control/clients': { clients: [{ name: 'TV', ids: ['192.0.2.5'] }] },
    'GET /control/stats?recent=86400000': { ...quiet, top_clients: [{ '192.0.2.5': 8 }, { '192.0.2.6': 2 }] },
  });
  expect(await plugin.ask('clients', 'adguard')).toEqual([
    { name: 'TV', ip: '192.0.2.5', queries: 8 },
    { name: '192.0.2.6', ip: '192.0.2.6', queries: 2 },
  ]);
});

test('shows and installs an update', async () => {
  const latest = { disabled: false, new_version: 'v0.107.60', can_autoupdate: true };
  await using plugin = await open({
    'GET /control/status': status,
    'POST /control/version.json': latest,
    'POST /control/update': 'OK',
  });
  const { update } = await plugin.collect('updates');
  expect(update).toMatchObject([{ installed: '0.107.50', available: '0.107.60', cannot: [] }]);
  plugin.answer('GET /control/status', { ...status, version: 'v0.107.60' });
  await plugin.call('updates.install', { update: update![0] });
  expect(plugin.changes.at(-1)!.path).toBe('/control/update');
});

test('says what is wrong with the connection', async () => {
  await using plugin = await open();
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
  plugin.break(undefined);
  plugin.answer('GET /control/status', '<html></html>');
  await expect(plugin.test()).rejects.toThrow('There is no AdGuard Home at this address');
  await expect(plugin.collect('status')).rejects.toBeTruthy();
});
