import { type Answers, fixture, openPlugin, reply } from '@labstead/kit/test';
import { describe, expect, test } from 'vitest';
import { placesOf } from '../src/rule.ts';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:8080' };
const recorded = async (version: string) => fixture(new URL(`fixtures/${version}.json`, import.meta.url));
const made = (rawdata: object, more: Answers = {}) =>
  openPlugin(folder, {
    answers: {
      'GET /api/rawdata': rawdata,
      'GET /api/entrypoints?per_page=100': [
        { name: 'websecure', address: '8.8.4.4:443', http: { tls: {}, middlewares: ['login@file'] } },
        { name: 'web', address: ':80' },
        { name: 'dns', address: ':53/udp' },
      ],
      'GET /metrics': reply(404),
      'GET /api/certificates?per_page=1000': reply(404),
      ...more,
    },
    fields,
  });
const router = (more: object) => ({ entryPoints: ['web'], service: 'app', status: 'enabled', ...more });

describe.each(['v2', 'v3'])('%s', (version) => {
  test('shows routes, requests and certificates', async () => {
    await using plugin = await openPlugin(folder, { answers: await recorded(version), fields });
    expect(await plugin.test()).toEqual({ name: 'Traefik', version: version === 'v2' ? '2.11.67' : '3.8.3' });
    const { route, certificate } = await plugin.collect();
    expect(Object.fromEntries(route!.map((one) => [one.id, one]))).toMatchObject({
      'broken.home.example': { state: 'down' },
      'dead.home.example': { state: 'down', requests: 1, errors: 1 },
      'photos.home.example': { state: 'running', encrypted: true, protection: 'password', reach: 'local' },
      'wiki.home.example': { protection: 'single', target: 'http://web.home.example:80' },
      'docs.home.example': { link: 'http://docs.home.example' },
      'shop.home.example/api': { path: '/api', encrypted: true, protection: 'password', requests: 1, errors: 0 },
      'tcp/db@file/postgres/192.0.2.10': { name: 'Port 5432', host: '192.0.2.10:5432' },
    });
    expect(route!.some(({ id }) => id.includes('@internal'))).toBe(false);
    expect(certificate).toHaveLength(version === 'v2' ? 0 : 1);
  });
});

test('reads routes of a real K3s cluster', async () => {
  await using plugin = await openPlugin(folder, { answers: await recorded('k3s'), fields });
  const { route } = await plugin.collect('routes');
  expect(route).toMatchObject([
    { id: 'photos.home.example', state: 'down', encrypted: true, protection: 'password' },
    { id: 'whoami.home.example', state: 'running', target: 'http://192.0.2.15:80', protection: 'none' },
    { name: 'db.home.example', host: 'db.home.example', state: 'down' },
  ]);
});

test('reads routes of Kubernetes, public addresses and protection', async () => {
  await using plugin = await made({
    routers: {
      'media-photos-7f3a@kubernetescrd': router({
        rule: 'Host(`photos.example.com`) && PathPrefix(`/`)',
        entryPoints: ['websecure'],
        service: 'media-photos-7f3a',
        middlewares: ['media-chain@kubernetescrd'],
        tls: {},
      }),
      'media-old-1@kubernetes': router({ rule: 'Host("old.example.com")', middlewares: ['gate@docker'] }),
      'oidc@docker': router({ rule: 'Host(`oidc.example.com`)', middlewares: ['login-oidc'] }),
      'no-host@docker': router({ rule: 'PathPrefix(`/x`)' }),
    },
    services: {
      'media-photos-7f3a@kubernetescrd': {
        loadBalancer: { servers: [{ url: 'http://10.42.0.7:3001' }, { url: 'http://10.42.0.8:3001' }] },
        serverStatus: { 'http://10.42.0.7:3001': 'DOWN', 'http://10.42.0.8:3001': 'UP' },
      },
    },
    middlewares: {
      'media-chain@kubernetescrd': { chain: { middlewares: ['media-auth'] } },
      'media-auth@kubernetescrd': { forwardAuth: { address: 'http://auth.example.com' } },
      'gate@docker': { forwardAuth: { address: 'http://crowdsec-bouncer:8080' } },
      'login-oidc@docker': { plugin: { 'traefik-oidc-auth': {} } },
      'login@file': { basicAuth: { users: [] } },
    },
    udpRouters: { 'dns@file': { entryPoints: ['dns'], service: 'dns', status: 'enabled' } },
  });
  const { route, certificate } = await plugin.collect();
  expect(route).toMatchObject([
    { id: 'photos.example.com', state: 'running', protection: 'single', reach: 'public' },
    { id: 'old.example.com', protection: 'none' },
    { id: 'oidc.example.com', protection: 'single' },
    { name: 'Port 53', host: '192.0.2.10:53' },
  ]);
  expect(route![0].path).toBeUndefined();
  expect(route![1].reach).toBeUndefined();
  expect(route![0].requests).toBeUndefined();
  expect(certificate).toEqual([]);
});

test('joins an address that exists with and without encryption', async () => {
  const rule = 'Host(`app.example.com`)';
  await using plugin = await made(
    {
      routers: {
        'app@docker': router({ rule, entryPoints: ['websecure'], tls: {} }),
        'app-http@docker': router({ rule, service: 'noop@internal' }),
      },
      services: {},
      middlewares: { 'login@file': { basicAuth: { users: [] } } },
    },
    {
      'GET /metrics': [
        'traefik_router_requests_total{code="200",method="GET",protocol="http",router="app@docker",service="app@docker"} 40',
        'traefik_router_requests_total{code="502",method="GET",protocol="http",router="app@docker",service="app@docker"} 2',
        'traefik_router_requests_total{code="301",method="GET",protocol="http",router="app-http@docker",service="noop@internal"} 8',
      ].join('\n'),
    },
  );
  const { route } = await plugin.collect('routes');
  expect(route).toMatchObject([{ encrypted: true, requests: 50, errors: 2, protection: 'password' }]);
});

test('works without any route', async () => {
  await using plugin = await made({});
  expect(await plugin.collect()).toMatchObject({ route: [], certificate: [] });
});

test('reads rules', () => {
  expect(placesOf('Host(`a.example.com`, `B.example.com`) && !Host(`c.example.com`)')).toEqual([
    { host: 'a.example.com' },
    { host: 'b.example.com' },
  ]);
  expect(placesOf('HostRegexp(`^.+\\.example\\.com$`) && Path(`/x`)')).toEqual([{ host: '*.example.com', path: '/x' }]);
  expect(placesOf('HostRegexp(`{sub:[a-z]+}.example.com`)')).toEqual([{ host: '*.example.com' }]);
  expect(placesOf('HostRegexp(`^(a|b)[0-9]{2}$`)')).toEqual([]);
});

test('says what is wrong', async () => {
  await using plugin = await made({});
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break(reply(404, '404 page not found'));
  await expect(plugin.test()).rejects.toThrow('The API of Traefik is not on');
  plugin.break(reply(200, '<html>'));
  await expect(plugin.test()).rejects.toThrow('There is no Traefik API');
  plugin.break('refused');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'refused' });
});
