import { type Answers, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const API = 'https://api.nextdns.io/profiles';
const profile = (id: string, role = 'owner') => ({ id, name: `Profile ${id}`, role, fingerprint: `fp${id}` });
const hours = [2, 1, 0].map((back) => new Date(Math.floor(Date.now() / 3_600_000 - back) * 3_600_000).toISOString());
const answers: Answers = {
  [`GET ${API}`]: { data: [profile('abc123'), profile('def456', 'viewer')] },
  [`GET ${API}/abc123`]: {
    data: { id: 'abc123', name: 'Home', denylist: [{ id: 'bad.example', active: true }], allowlist: [] },
  },
  [`GET ${API}/def456`]: { data: { id: 'def456', name: null } },
  [`GET ${API}/abc123/analytics/status;series`]: {
    data: [
      { status: 'default', queries: [75, 42, 68] },
      { status: 'blocked', queries: [8, 0, 3] },
    ],
    meta: { series: { times: hours, interval: 3600 }, pagination: { cursor: null } },
  },
  [`GET ${API}/abc123/analytics/devices`]: {
    data: [
      { id: '8TD1G', name: 'Kitchen tablet', localIp: '192.0.2.8', queries: 614 },
      { id: '__UNIDENTIFIED__', queries: 82 },
    ],
  },
};
const open = (more: Answers = {}, fields: Record<string, string> = {}) =>
  openPlugin(folder, { answers: { ...answers, ...more }, fields: { key: 'test', ...fields } });
const ready = async (more: Answers = {}) => {
  const plugin = await open(more);
  await plugin.collect();
  return plugin;
};

test('connects and shows what is blocked', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ name: 'NextDNS', about: 'Home', same: 'abc123', cannot: [] });
  const { adblock } = await plugin.collect();
  expect(adblock).toMatchObject([{ id: 'abc123', state: 'running', queries: 196, blocked: 11, clients: 1 }]);
  expect(adblock![0].link).toBe('https://my.nextdns.io/abc123/analytics');
});

test('uses the chosen profile and knows that it is shared', async () => {
  await using plugin = await open({}, { profile: 'def456' });
  expect(await plugin.test()).toMatchObject({ same: 'def456', cannot: ['allowDomain', 'blockDomain'] });
  await using other = await open({}, { profile: 'nothere' });
  await expect(other.test()).rejects.toThrow('no such profile');
});

test('allows a domain, also when it is on the list already', async () => {
  await using plugin = await ready({
    [`DELETE ${API}/abc123/denylist/ads.example.com`]: reply(404, { errors: [{ code: 'notFound' }] }),
    [`POST ${API}/abc123/allowlist`]: { errors: [{ code: 'duplicate' }] },
    [`PATCH ${API}/abc123/allowlist/ads.example.com`]: '',
    [`DELETE ${API}/abc123/allowlist/ads.example.com`]: '',
    [`POST ${API}/abc123/denylist`]: { errors: [{ code: 'listLimitExceeded' }] },
  });
  await plugin.act('allowDomain', 'abc123', { domain: 'ads.example.com' });
  expect(plugin.changes.map(({ method, body }) => [method, body])).toEqual([
    ['DELETE', undefined],
    ['POST', { id: 'ads.example.com', active: true }],
    ['PATCH', { active: true }],
  ]);
  await expect(plugin.act('blockDomain', 'abc123', { domain: 'ads.example.com' })).rejects.toThrow('is full');
});

test('answers questions', async () => {
  const entry = { domain: 'ads.example.com', status: 'blocked', reasons: [{ id: 'x', name: 'Ads list' }] };
  await using plugin = await ready({
    [`GET ${API}/abc123/analytics/domains?from=-1d&limit=20&status=blocked`]: {
      data: [{ domain: 'ads.example.com', queries: 86 }],
    },
    [`GET ${API}/abc123/analytics/domains?from=-1d&limit=20&status=default%2Callowed`]: {
      data: [{ domain: 'example.org', queries: 21 }],
    },
    [`GET ${API}/abc123/logs`]: { data: [entry] },
  });
  expect(await plugin.ask('clients', 'abc123')).toEqual([
    { name: 'Kitchen tablet', ip: '192.0.2.8', queries: 614 },
    { name: 'Other devices', queries: 82 },
  ]);
  const why = (domain: string) => plugin.ask('why', 'abc123', { domain });
  expect(await why('ads.example.com')).toMatchObject({ blocked: true, list: 'Ads list' });
  expect(await why('www.bad.example')).toMatchObject({ blocked: true, rule: 'bad.example' });
  expect(await why('other.example')).toMatchObject({ blocked: false });
  expect(await plugin.ask('domains', 'abc123')).toEqual([
    { domain: 'ads.example.com', queries: 86, blocked: true },
    { domain: 'example.org', queries: 21, blocked: false },
  ]);
});

test('says what is wrong with the connection', async () => {
  await using plugin = await open({ [`GET ${API}`]: reply(403, { errors: [{ code: 'authRequired' }] }) });
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.answer(`GET ${API}`, { data: [] });
  await expect(plugin.test()).rejects.toThrow('This account has no profile');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
