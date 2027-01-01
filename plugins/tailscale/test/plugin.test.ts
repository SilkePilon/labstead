import { readFile } from 'node:fs/promises';
import { type Answers, openPlugin, type PluginOptions, reply } from '@labstead/kit/test';
import { describe, expect, test } from 'vitest';
import type { Row } from '../../_arr/api.ts';

const folder = new URL('..', import.meta.url);
const API = 'https://api.tailscale.com/api/v2';
const soon = new Date(Date.now() + 5 * 86_400_000).toISOString();

describe('the account', () => {
  const laptop = {
    nodeId: 'n1CNTRL',
    name: 'laptop.tail1a2b.ts.net',
    hostname: 'Laptop',
    addresses: ['100.64.0.1', 'fd7a:115c:a1e0::1'],
    user: 'alex@example.com',
    clientVersion: '1.104.7-tcbc74fe48',
    os: 'linux',
    distro: { name: 'ubuntu', version: '26.04' },
    created: '2026-06-01T10:00:00Z',
    connectedToControl: true,
    keyExpiryDisabled: false,
    expires: soon,
    authorized: true,
    enabledRoutes: [],
    advertisedRoutes: ['192.0.2.0/24'],
  };
  const answers: Answers = {
    [`POST ${API}/oauth/token`]: { access_token: 'short-lived-token', expires_in: 3600 },
    [`GET ${API}/tailnet/-/settings`]: { devicesApprovalOn: true },
    [`GET ${API}/tailnet/-/devices`]: {
      devices: [
        laptop,
        {
          ...laptop,
          nodeId: 'n2CNTRL',
          name: 'phone.tail1a2b.ts.net',
          hostname: 'phone',
          os: 'iOS',
          distro: undefined,
          authorized: false,
          connectedToControl: false,
          lastSeen: '2026-12-31T10:00:00Z',
          keyExpiryDisabled: true,
          advertisedRoutes: [],
        },
        { ...laptop, nodeId: 'n3CNTRL', name: 'shared.other.ts.net', isExternal: true, tags: [] },
      ],
    },
    [`GET ${API}/tailnet/-/services`]: {
      vipServices: [{ id: 'v1', name: 'svc:photos', displayName: 'Photos', ports: ['tcp:443'] }],
    },
    [`GET ${API}/tailnet/-/services/svc%3Aphotos/devices`]: {
      hosts: [{ stableNodeID: 'n1CNTRL', approvalLevel: 'approved:auto', configured: 'ready' }],
    },
    [`GET ${API}/tailnet/-/logging/configuration`]: {
      logs: [
        {
          eventTime: '2026-12-31T09:00:00Z',
          eventGroupID: 'g1',
          action: 'CREATE',
          target: { id: 'n2CNTRL', name: 'phone.tail1a2b.ts.net', type: 'NODE' },
        },
        { eventTime: '2026-12-31T09:00:00Z', eventGroupID: 'g2', action: 'LOGIN', target: { id: 'u', type: 'USER' } },
      ],
    },
  };
  const open = (more: Answers = {}) =>
    openPlugin(folder, { answers: { ...answers, ...more }, fields: { key: 'test' } });

  test('shows devices, services and events', async () => {
    await using plugin = await open();
    expect(await plugin.test()).toMatchObject({ about: '3 devices', same: 'account tail1a2b.ts.net' });
    const { device, route, event, issue } = await plugin.collect();
    expect(device).toMatchObject([
      {
        id: 'n1CNTRL',
        name: 'laptop',
        state: 'online',
        type: 'laptop',
        os: 'Ubuntu 26.04',
        version: '1.104.7',
        owner: 'alex@example.com',
        expiresAt: Date.parse(soon),
        cannot: [],
      },
      { name: 'phone', state: 'blocked', type: 'phone', os: 'iOS', cannot: ['extend'] },
      { name: 'shared', cannot: ['block', 'unblock', 'extend', 'remove'] },
    ]);
    expect(route).toMatchObject([
      { name: 'Photos', host: 'photos.tail1a2b.ts.net', link: 'https://photos.tail1a2b.ts.net', state: 'running' },
    ]);
    expect(event).toMatchObject([{ id: 'g1:n2CNTRL', name: 'phone was added', type: 'other' }]);
    expect(issue).toMatchObject([{ id: 'routes:n1CNTRL', why: '192.0.2.0/24' }]);
  });

  test('asks for one token and uses it for everything', async () => {
    await using plugin = await open();
    await plugin.collect();
    const logins = plugin.sent.filter(({ path }) => path!.endsWith('/oauth/token'));
    expect(logins.length).toBeGreaterThan(0);
    const others = plugin.sent.filter(({ path }) => !path!.endsWith('/oauth/token'));
    expect(new Set(others.map(({ headers }) => headers?.Authorization))).toEqual(new Set(['Bearer short-lived-token']));
  });

  test('uses an access token as it is', async () => {
    await using plugin = await open({ [`POST ${API}/oauth/token`]: reply(401, { message: 'API token invalid' }) });
    await plugin.test();
    expect(plugin.sent.at(-1)!.headers!.Authorization).toMatch(/^Bearer .+/);
    plugin.answer(`GET ${API}/tailnet/-/devices`, reply(401, { message: 'API token invalid' }));
    await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  });

  test('works with a credential that only reads devices', async () => {
    const denied = reply(403, { message: 'calling actor does not have enough permissions' });
    await using plugin = await open({
      [`GET ${API}/tailnet/-/settings`]: denied,
      [`GET ${API}/tailnet/-/services`]: denied,
      [`GET ${API}/tailnet/-/logging/configuration`]: denied,
    });
    const { device, route, event } = await plugin.collect();
    expect(device![0].cannot).toEqual(['block']);
    expect([route, event]).toEqual([[], []]);
  });

  test('changes a device', async () => {
    const path = `${API}/device/n1CNTRL`;
    await using plugin = await open({
      [`POST ${path}/authorized`]: {},
      [`POST ${path}/key`]: {},
      [`POST ${path}/routes`]: {},
      [`GET ${path}/routes`]: { advertisedRoutes: ['192.0.2.0/24'], enabledRoutes: ['0.0.0.0/0'] },
      [`DELETE ${path}`]: '',
    });
    await plugin.collect();
    for (const action of ['block', 'unblock', 'extend', 'remove']) await plugin.act(action, 'device:n1CNTRL');
    await plugin.act('allowRoutes', 'routes:n1CNTRL');
    const changes = plugin.changes.filter(({ path: one }) => !one!.endsWith('/oauth/token'));
    expect(changes.map(({ method, path: one, body }) => [method, one!.split('/device/')[1], body])).toEqual([
      ['POST', 'n1CNTRL/authorized', { authorized: false }],
      ['POST', 'n1CNTRL/authorized', { authorized: true }],
      ['POST', 'n1CNTRL/key', { keyExpiryDisabled: true }],
      ['DELETE', 'n1CNTRL', undefined],
      ['POST', 'n1CNTRL/routes', { routes: ['0.0.0.0/0', '192.0.2.0/24'] }],
    ]);
  });
});

describe('a connected machine', async () => {
  const recorded = await readFile(new URL('fixtures/status.txt', import.meta.url), 'utf8');
  const part = (id: string, image: string) => ({
    kind: 'part',
    id,
    name: id,
    state: 'running',
    type: 'container',
    image,
    from: [],
  });
  const seen = { part: [part('web', 'nginx'), part('vpn', 'ghcr.io/tailscale/tailscale:latest')], machine: [] };
  const answering =
    (text: string, pings = ''): NonNullable<PluginOptions['run']> =>
    (target, _command, { input }) => {
      if (target !== 'vpn') return { code: 127, out: '', err: '' };
      return { code: 0, out: String(input).includes(' ping ') ? pings : text, err: '' };
    };
  const edited = (change: (status: Row, serve: Row) => void) => {
    const [status, serve] = recorded.split('--labstead--').map((text) => JSON.parse(text));
    change(status, serve);
    return `${JSON.stringify(status)}\n--labstead--\n${JSON.stringify(serve)}`;
  };
  const open = (options: PluginOptions = {}) => openPlugin(folder, { seen, run: answering(recorded), ...options });

  test('finds the container by itself and shows devices', async () => {
    await using plugin = await open();
    expect(await plugin.test()).toMatchObject({ version: '1.104.7', about: '2 devices' });
    const { device, route, issue, event } = await plugin.collect('devices', 'published', 'events');
    expect(device!.map(({ name }) => name).sort()).toEqual(['laptop-1', 'nas']);
    expect(device!.find(({ name }) => name === 'nas')).toMatchObject({
      version: '1.104.7',
      tags: ['server'],
      os: 'Linux',
    });
    expect(device![0].cannot).toContain('remove');
    expect(route).toMatchObject([
      { name: 'nas.net.example.com', link: 'http://nas.net.example.com/', target: '127.0.0.1:3000', reach: 'private' },
    ]);
    expect([issue, event]).toEqual([[], []]);
  });

  test('tells how active devices are connected', async () => {
    const text = edited(({ Peer: peers }) => {
      const [first] = Object.values(peers) as Row[];
      Object.assign(first!, { Online: true, Active: true, ID: 'a', TailscaleIPs: ['100.64.0.1'] });
      peers.second = {
        ...first,
        ID: 'b',
        HostName: 'tv',
        DNSName: 'tv.net.example.com.',
        TailscaleIPs: ['100.64.0.8'],
      };
    });
    const pings =
      'pong from laptop (100.64.0.1) via 192.0.2.4:34747 in 3ms\npong from tv (100.64.0.8) via DERP(fra) in 31ms\n';
    await using plugin = await open({ run: answering(text, pings) });
    await plugin.collect('devices');
    const { device } = await plugin.collect('paths');
    expect(device!.find(({ id }) => id === 'a')).toMatchObject({ connection: 'direct', latency: 3 });
    expect(device!.find(({ id }) => id === 'b')).toMatchObject({
      connection: 'relayed',
      latency: 31,
      through: 'relay fra',
    });
  });

  test('marks what Funnel publishes as public and leaves rented exit nodes out', async () => {
    const text = edited((status, serve) => {
      const [first] = Object.values(status.Peer) as Row[];
      status.Peer.rented = { ...first, ID: 'm', Tags: ['tag:mullvad-exit-node'] };
      Object.assign(serve, {
        TCP: { 443: { HTTPS: true } },
        Web: {
          'nas.net.example.com:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:80' }, '/docs': { Path: '/srv' } } },
        },
        AllowFunnel: { 'nas.net.example.com:443': true },
      });
    });
    await using plugin = await open({ run: answering(text) });
    const { device, route } = await plugin.collect('devices', 'published');
    expect(device!.length).toBe(2);
    expect(route).toMatchObject([
      { name: 'nas.net.example.com', reach: 'public', encrypted: true },
      { name: 'nas.net.example.com/docs', path: '/docs', link: 'https://nas.net.example.com/docs' },
    ]);
  });

  test('says when Tailscale is nowhere, or not where it should be', async () => {
    await using plugin = await open({ seen: { part: [part('web', 'nginx')], machine: [] } });
    await expect(plugin.test()).rejects.toThrow('No container or machine with Tailscale found');
    await using other = await open({ fields: { place: 'attic' } });
    await expect(other.test()).rejects.toThrow('called attic');
  });
});
