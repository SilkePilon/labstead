import { type Answers, chunks, fixture, openPlugin, reply } from '@labstead/kit/test';
import { describe, expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10', password: 'test' };
const recorded = {
  v6: await fixture(new URL('fixtures/v6.json', import.meta.url)),
  v5: await fixture(new URL('fixtures/v5.json', import.meta.url)),
};
const open = (version: 'v5' | 'v6', answers: Answers = {}) =>
  openPlugin(folder, { answers: { ...recorded[version], ...answers }, fields });
const ready = async (version: 'v5' | 'v6', answers: Answers = {}) => {
  const plugin = await open(version, answers);
  await plugin.collect('status');
  return plugin;
};
const list = { address: 'https://lists.example.com/hosts', comment: 'Ads', enabled: true, type: 'block' };
const searched = (domains: object[], gravity: object[]) => ({ search: { domains, gravity } });
const version = (docker: string | null, remote: string | null) => ({
  version: { core: { local: { version: 'v6.5' }, remote: { version: remote } }, docker: { local: docker } },
});

describe('version 6', () => {
  test('connects and shows what is blocked', async () => {
    await using plugin = await open('v6');
    expect(await plugin.test()).toMatchObject({ name: 'Pi-hole', version: '6.6', cannot: [] });
    const { adblock, device, update } = await plugin.collect();
    expect(adblock).toMatchObject([{ id: 'pihole', state: 'running', listed: 85917, clients: 3 }]);
    expect(adblock![0].queries).toBeGreaterThan(adblock![0].blocked);
    expect(adblock![0].blocked).toBeGreaterThan(0);
    expect(device!.length).toBe(2);
    expect(update).toEqual([]);
  });

  test('joins devices by their hardware address and leaves the server itself out', async () => {
    const now = Math.floor(Date.now() / 1000);
    const row = { interface: 'eth0', firstSeen: now - 9000, lastQuery: now - 60, numQueries: 12 };
    await using plugin = await open('v6', {
      'GET /api/network/devices?max_addresses=8&max_devices=200': {
        devices: [
          {
            ...row,
            hwaddr: '02:00:00:00:00:07',
            ips: [
              { ip: '192.0.2.7', name: 'laptop.lan', lastSeen: now },
              { ip: '2001:db8::7', name: null, lastSeen: now - 50 },
            ],
          },
          {
            ...row,
            hwaddr: 'ip-192.0.2.8',
            lastQuery: now - 7200,
            ips: [{ ip: '192.0.2.8', name: null, lastSeen: now }],
          },
          { ...row, hwaddr: '00:00:00:00:00:00', interface: 'lo', ips: [] },
          { ...row, hwaddr: '02:00:00:00:00:09', numQueries: 0, ips: [] },
        ],
      },
    });
    const { device } = await plugin.collect('devices');
    expect(device).toMatchObject([
      {
        name: 'laptop',
        state: 'online',
        queries: 12,
        macs: ['02:00:00:00:00:07'],
        hostnames: ['laptop.lan'],
        ips: ['192.0.2.7', '2001:db8::7'],
      },
      { name: '192.0.2.8', state: 'offline' },
    ]);
    expect(device![1].macs).toBeUndefined();
  });

  test('pauses for a time, pauses until resumed, and resumes', async () => {
    await using plugin = await ready('v6', {
      'POST /api/dns/blocking': {},
      'GET /api/dns/blocking': { blocking: 'disabled', timer: 90 },
    });
    await plugin.act('pause', 'pihole', { time: 300_000 });
    await plugin.act('pause', 'pihole', {});
    await plugin.act('resume', 'pihole');
    const sent = plugin.changes.filter(({ path }) => path === '/api/dns/blocking');
    expect(sent.map(({ body }) => body)).toEqual([
      { blocking: false, timer: 300 },
      { blocking: false, timer: null },
      { blocking: true, timer: null },
    ]);
    const { adblock } = await plugin.collect('status');
    expect(adblock![0].state).toBe('stopped');
    expect(adblock![0].pausedUntil).toBeGreaterThan(Date.now() + 60_000);
  });

  test('allows one domain and blocks a domain with everything below it', async () => {
    const done = { processed: { errors: [], success: [{}] } };
    const regex = encodeURIComponent('(\\.|^)example\\.com$');
    await using plugin = await ready('v6', {
      'DELETE /api/domains/deny/exact/ads.example.com': '',
      'PUT /api/domains/allow/exact/ads.example.com': done,
      [`DELETE /api/domains/allow/regex/${regex}`]: reply(404, {}),
      [`PUT /api/domains/deny/regex/${regex}`]: done,
      'DELETE /api/domains/deny/exact/bad.example.com': reply(404, {}),
      'PUT /api/domains/allow/exact/bad.example.com': { processed: { errors: [{ error: 'Invalid domain' }] } },
    });
    await plugin.act('allowDomain', 'pihole', { domain: 'https://ads.example.com/x' });
    await plugin.act('blockDomain', 'pihole', { domain: '*.example.com' });
    expect(
      plugin.changes.map(({ method, path }) => `${method} ${path}`).filter((one) => one.includes('domains')),
    ).toEqual([
      'DELETE /api/domains/deny/exact/ads.example.com',
      'PUT /api/domains/allow/exact/ads.example.com',
      `DELETE /api/domains/allow/regex/${regex}`,
      `PUT /api/domains/deny/regex/${regex}`,
    ]);
    await expect(plugin.act('allowDomain', 'pihole', { domain: 'bad.example.com' })).rejects.toThrow('Invalid domain');
    await expect(plugin.act('allowDomain', 'pihole', { domain: 'no' })).rejects.toThrow('Enter a domain');
  });

  test('updates the block lists and notices when that fails', async () => {
    await using plugin = await ready('v6', {
      'POST /api/action/gravity': chunks('Target: x\n', '  [i] Number of gravity domains: 1200 (1100 unique)\n'),
    });
    await plugin.act('refresh', 'pihole');
    plugin.answer('POST /api/action/gravity', chunks('Target: x\n'));
    await expect(plugin.act('refresh', 'pihole')).rejects.toThrow('did not finish');
    plugin.answer('POST /api/action/gravity', reply(409, {}));
    await expect(plugin.act('refresh', 'pihole')).rejects.toThrow('already');
  });

  test('tells why a domain is blocked', async () => {
    await using plugin = await ready('v6', {
      'GET /api/search/a.example.com': searched([], [list]),
      'GET /api/search/b.example.com': searched(
        [{ type: 'allow', kind: 'exact', domain: 'b.example.com', enabled: true }],
        [list],
      ),
      'GET /api/search/c.example.com': searched([{ type: 'deny', kind: 'regex', domain: '^c', enabled: true }], []),
      'GET /api/search/d.example.com': searched([], []),
      'GET /api/queries': { queries: [{ status: 'GRAVITY_CNAME', cname: 'tracker.example.net' }] },
    });
    const ask = (domain: string) => plugin.ask('why', 'pihole', { domain });
    expect(await ask('a.example.com')).toEqual({
      domain: 'a.example.com',
      blocked: true,
      reason: 'On a block list',
      list: 'Ads',
    });
    expect(await ask('b.example.com')).toMatchObject({ blocked: false, reason: 'Allowed by a rule' });
    expect(await ask('c.example.com')).toMatchObject({ blocked: true, rule: '^c' });
    expect(await ask('d.example.com')).toMatchObject({ blocked: true, rule: 'tracker.example.net' });
  });

  test('lists domains and devices', async () => {
    await using plugin = await ready('v6', {
      'GET /api/stats/top_domains?blocked=true&count=20': { domains: [{ domain: 'ads.example.com', count: 9 }] },
      'GET /api/stats/top_domains?blocked=false&count=20': { domains: [{ domain: 'example.com', count: 20 }] },
      'GET /api/stats/top_clients?blocked=false&count=20': {
        clients: [
          { name: 'tv.lan', ip: '192.0.2.5', count: 30 },
          { name: '', ip: '192.0.2.6', count: 3 },
        ],
      },
      'GET /api/stats/top_clients?blocked=true&count=20': { clients: [{ name: 'tv.lan', ip: '192.0.2.5', count: 9 }] },
    });
    expect(await plugin.ask('domains', 'pihole')).toEqual([
      { domain: 'ads.example.com', queries: 9, blocked: true },
      { domain: 'example.com', queries: 20, blocked: false },
    ]);
    expect(await plugin.ask('clients', 'pihole')).toEqual([
      { name: 'tv.lan', ip: '192.0.2.5', queries: 30, blocked: 9 },
      { name: '192.0.2.6', ip: '192.0.2.6', queries: 3, blocked: 0 },
    ]);
  });

  test('reports problems and updates only the site does not know already', async () => {
    const message = (id: number, type: string) => ({ id, type, timestamp: 1_798_000_000, plain: `About ${type}` });
    await using plugin = await open('v6', {
      'GET /api/info/messages': { messages: [message(1, 'LOAD'), message(2, 'LIST')] },
      'DELETE /api/info/messages/2': '',
      'GET /api/info/version': version(null, 'v6.6'),
    });
    const { issue, update } = await plugin.collect('problems', 'updates');
    expect(issue).toMatchObject([{ id: '2', name: 'Block list not available', why: 'About LIST' }]);
    expect(update).toMatchObject([{ installed: '6.5', available: '6.6', cannot: ['updates'] }]);
    await plugin.act('resolve', 'issue:2');
    expect(plugin.changes.at(-1)).toMatchObject({ method: 'DELETE', path: '/api/info/messages/2' });
    plugin.answer('GET /api/info/version', version(null, null));
    expect((await plugin.collect('updates')).update).toEqual([]);
  });

  test('gives the last day as history', async () => {
    await using plugin = await open('v6');
    const args = {
      item: { id: 'pihole' },
      field: 'queries',
      from: Date.now() - 3_600_000,
      to: Date.now(),
      step: 3_600_000,
    };
    const points = (await plugin.call('history.read', args)) as [number, number][];
    expect(points.length).toBeGreaterThan(100);
    expect(points.every(([, value], i) => i === 0 || value >= points[i - 1]![1])).toBe(true);
  });

  test('refuses an answer that is not complete', async () => {
    await using plugin = await open('v6', { 'GET /api/history': '{"history":[{"times' });
    await expect(plugin.collect('status')).rejects.toBeTruthy();
  });
});

describe('the session', () => {
  const closed = (totp = false) => reply(401, { session: { valid: false, totp, sid: null } });
  const openWith = (answers: Answers) => open('v6', { 'GET /api/auth': closed(), ...answers });
  const session = (plugin: Awaited<ReturnType<typeof open>>) => plugin.call('connect.session');

  test('logs in with the password and sends the id of the session', async () => {
    await using plugin = await openWith({ 'POST /api/auth': { session: { valid: true, sid: 'one' } } });
    expect(await session(plugin)).toEqual({ headers: { 'X-FTL-SID': 'one' } });
  });
  test('needs nothing when there is no password', async () => {
    await using plugin = await openWith({ 'GET /api/auth': { session: { valid: true, sid: null } } });
    expect(await session(plugin)).toEqual({});
  });
  test('says what is wrong', async () => {
    await using plugin = await openWith({ 'POST /api/auth': closed() });
    await expect(session(plugin)).rejects.toMatchObject({ code: 'login' });
    plugin.answer('GET /api/auth', closed(true));
    await expect(session(plugin)).rejects.toThrow('app password');
    plugin.answer('POST /api/auth', reply(429, { error: { key: 'api_seats_exceeded' } }));
    await expect(session(plugin)).rejects.toMatchObject({ code: 'limit' });
  });
});

describe('version 5', () => {
  const sent = (plugin: Awaited<ReturnType<typeof open>>) =>
    plugin.sent
      .filter(
        ({ path, query }) =>
          path === '/admin/api.php' && query && ['list', 'enable', 'disable'].some((key) => key in query),
      )
      .map(({ query }) => Object.fromEntries(Object.entries(query!).filter(([key]) => key !== 'auth')));

  test('connects, shows counts and cannot update lists', async () => {
    await using plugin = await open('v5');
    expect(await plugin.test()).toMatchObject({ version: '5.18.3', cannot: ['refresh'] });
    const { adblock, device } = await plugin.collect();
    expect(adblock).toMatchObject([{ state: 'running', listed: 85917, clients: 1 }]);
    expect(device).toEqual([]);
  });
  test('pauses and remembers until when', async () => {
    await using plugin = await ready('v5', {
      'GET /admin/api.php': ({ query }: { query: Record<string, string> }) =>
        'summaryRaw' in query
          ? { status: 'disabled', domains_being_blocked: 5 }
          : 'overTimeData10mins' in query
            ? { domains_over_time: { 1798787100: 8 }, ads_over_time: { 1798787100: 3 } }
            : 'version' in query
              ? { version: 3 }
              : { status: 'disabled' },
    });
    await plugin.act('pause', 'pihole', { time: 60_000 });
    expect(sent(plugin)).toEqual([{ disable: 60 }]);
  });
  test('says that the token is wrong', async () => {
    await using plugin = await openPlugin(folder, {
      answers: {
        'GET /api/info/login': reply(404, 'Not found'),
        'GET /admin/api.php?version=': { version: 3 },
        'GET /admin/api.php': [],
      },
      fields,
    });
    await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  });
});

test('says when there is no Pi-hole', async () => {
  await using plugin = await openPlugin(folder, {
    answers: { 'GET /api/info/login': '<html></html>', 'GET /admin/api.php': '<html></html>' },
    fields,
  });
  await expect(plugin.test()).rejects.toThrow('There is no Pi-hole at this address');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
