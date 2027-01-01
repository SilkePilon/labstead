import { type Answers, openPlugin, reply, series } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { protectionOf, rulesOf } from '../src/access.ts';
import { account, at, cloud, listed, local, numbers, pack, remote, tunnels, zone } from './account.ts';

const folder = new URL('..', import.meta.url);
const fields = { token: 'test' };
const open = (more: Answers = {}) => openPlugin(folder, { answers: cloud(more), fields });
const forbidden = reply(403, { success: false, errors: [{ code: 10000, message: 'Authentication error' }] });

test('connects', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Cloudflare', about: '1 domain', same: account });
});

test('shows tunnels and their public addresses', async () => {
  await using plugin = await open();
  const { tunnel, route } = await plugin.collect('tunnels');
  expect(tunnel).toMatchObject([
    {
      id: remote,
      name: 'home',
      state: 'running',
      connections: 3,
      hosts: 4,
      places: ['AMS', 'FRA'],
      version: '2026.12.1',
      since: Date.parse('2026-12-31T18:22:34.317Z'),
    },
    { id: local, state: 'down', connections: 0, hosts: 1, problem: 'No connection to Cloudflare' },
  ]);
  expect(route).toMatchObject([
    { host: 'photos.example.com', target: 'http://photos:2283', state: 'running', reach: 'public', protection: 'none' },
    { host: 'admin.example.com', path: '/login', protection: 'single', link: 'https://admin.example.com/login' },
    { host: 'share.example.com', protection: 'none' },
    { host: '*.dev.example.com', protection: 'single' },
    { host: 'files.example.com', state: 'down' },
  ]);
  expect(route![3].link).toBeUndefined();
});

test('reads addresses only now and then, and the state every time', async () => {
  const list = at(`/accounts/${account}/cfd_tunnel?is_deleted=false&per_page=100&page=1`);
  const degraded = [{ ...tunnels[0], status: 'degraded' }];
  await using plugin = await open({ [`GET ${list}`]: series(listed(tunnels), listed(degraded)) });
  await plugin.collect('tunnels');
  const before = plugin.sent.length;
  expect((await plugin.collect('tunnels')).tunnel).toMatchObject([{ state: 'degraded', hosts: 4 }]);
  expect(plugin.sent.length - before).toBe(1);
});

test('works with a token that may read less', async () => {
  await using plugin = await open({
    [`GET ${at(`/accounts/${account}/access/apps?per_page=100&page=1`)}`]: forbidden,
    [`GET ${at(`/zones/${zone}/dns_records?type=CNAME&per_page=1000&page=1`)}`]: forbidden,
    [`GET ${at(`/zones/${zone}/ssl/certificate_packs?per_page=50&page=1`)}`]: forbidden,
  });
  const { tunnel, route } = await plugin.collect('tunnels');
  expect(route).toHaveLength(4);
  expect(route!.every(({ protection }) => protection === undefined)).toBe(true);
  expect(tunnel![1].hosts).toBeUndefined();
  expect(await plugin.collect('certificates')).toMatchObject({ certificate: [] });
});

test('adds up the traffic of a domain', async () => {
  await using plugin = await open();
  const first = (await plugin.collect('sites')).site;
  expect(first).toMatchObject([
    {
      name: 'example.com',
      hosts: ['example.com'],
      requests: 1200,
      visitors: 120,
      errors: 3,
      blocked: 2,
      countries: [{ code: 'NL', visitors: 8 }],
    },
  ]);
  const sent = plugin.sent.filter(({ path }) => path?.endsWith('/graphql')).map(({ body }) => body);
  expect(sent).toMatchObject([{ variables: { zones: [zone] } }, { variables: { zones: [zone] } }]);
});

test('continues after the last time and keeps the numbers', async () => {
  const until = Date.now() - 30 * 60_000;
  await using plugin = await openPlugin(folder, {
    answers: cloud({ [`POST ${at('/graphql')}`]: numbers(0) }),
    fields,
    keep: { [`traffic ${zone}`]: { until, requests: 500, visitors: 50, errors: 5, blocked: 1 } },
  } as Parameters<typeof openPlugin>[1]);
  const { site } = await plugin.collect('sites');
  expect(site).toMatchObject([{ requests: 500, visitors: 50, errors: 5 }]);
});

test('says why there are no numbers', async () => {
  const message = 'zones not authorized for that zone';
  await using plugin = await open({ [`POST ${at('/graphql')}`]: { data: null, errors: [{ message }] } });
  await expect(plugin.collect('sites')).rejects.toThrow(message);
});

test('shows certificates that are in use', async () => {
  const path = at(`/zones/${zone}/ssl/certificate_packs?per_page=50&page=1`);
  await using plugin = await open({ [`GET ${path}`]: listed([pack(), pack({ id: 'b', status: 'expired' })]) });
  const { certificate } = await plugin.collect('certificates');
  expect(certificate).toMatchObject([
    { name: 'example.com', issuer: "Let's Encrypt", renews: true, expiresAt: Date.parse('2027-03-01') },
  ]);
});

test('reads all pages, and works without domains', async () => {
  const other = { id: 'b', name: 'example.org', account: { id: account } };
  await using many = await open({
    [`GET ${at('/zones?per_page=50&page=1')}`]: listed([{ id: zone, name: 'example.com' }], 1, 2),
    [`GET ${at('/zones?per_page=50&page=2')}`]: listed([other], 2, 2),
  });
  expect(await many.test()).toMatchObject({ about: '2 domains' });
  await using none = await open({
    [`GET ${at('/zones?per_page=50&page=1')}`]: listed([]),
    [`GET ${at('/accounts?per_page=50&page=1')}`]: listed([]),
  });
  expect(await none.collect()).toMatchObject({ tunnel: [], route: [], site: [], certificate: [] });
});

test('finds the rule that fits best', () => {
  const rules = rulesOf([
    { type: 'self_hosted', domain: '*.example.com', policies: [{ decision: 'allow' }] },
    { type: 'self_hosted', domain: 'open.example.com/hooks', policies: [{ decision: 'bypass' }] },
  ]);
  expect(protectionOf(rules, 'open.example.com/hooks/1')).toBe('none');
  expect(protectionOf(rules, 'open.example.com')).toBe('single');
  expect(protectionOf(rules, 'example.org')).toBe('none');
  expect(protectionOf(undefined, 'example.org')).toBeUndefined();
});

test('says what is wrong', async () => {
  await using plugin = await open();
  plugin.break(forbidden);
  await expect(plugin.test()).rejects.toThrow('The token is wrong');
  plugin.break(reply(400, { success: false, errors: [{ code: 6003, message: 'Invalid request headers' }] }));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break(reply(200, '<html>'));
  await expect(plugin.test()).rejects.toThrow('not complete');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
