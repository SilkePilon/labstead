import { type Answers, fixture, openPlugin, reply } from '@labstead/kit/test';
import { describe, expect, test } from 'vitest';
import { routesOf } from '../src/config.ts';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:2019' };
const recorded = await fixture(new URL('fixtures/v2.11.json', import.meta.url));
const open = (answers: Answers = {}) => openPlugin(folder, { answers: { ...recorded, ...answers }, fields });
const named = <T extends { id: string }>(list: T[]) => Object.fromEntries(list.map((one) => [one.id, one]));
const always = () => true;

test('shows the routes of a real configuration', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Caddy' });
  const { route } = await plugin.collect();
  expect(named(route!)).toMatchObject({
    'photos.home.example': { protection: 'password', encrypted: true, target: 'http://web:80', reach: 'local' },
    'sso.home.example': { protection: 'single', target: 'http://web:80' },
    'wiki.home.example': { target: 'http://web:80' },
    'docs.home.example/api': { path: '/api', target: 'http://api:8000' },
    'old.home.example': { target: 'https://photos.home.example' },
    'files.home.example': { state: 'running', requests: expect.any(Number) },
    'music.apps.home.example': { state: 'running' },
    'books.apps.home.example': { state: 'down' },
    'plain.home.example': { encrypted: false, link: 'http://plain.home.example' },
  });
  expect(route).toHaveLength(11);
  expect(named(route!)['wiki.home.example'].requests).toBeUndefined();
});

describe('inside a container', () => {
  const config = { apps: { http: { servers: { a: { listen: [':443'], routes: [] } } } } };
  const site = {
    match: [{ host: ['app.example.com'] }],
    handle: [{ handler: 'reverse_proxy', upstreams: [{ dial: 'app:80' }] }],
  };
  config.apps.http.servers.a.routes.push(site as never);
  const metrics =
    'caddy_http_request_duration_seconds_count{code="200",handler="subroute",host="app.example.com",method="GET",server="a"} 7\ncaddy_http_request_duration_seconds_count{code="502",handler="subroute",host="app.example.com",method="GET",server="a"} 2';
  const container = (id: string, image: string, state = 'running') => ({
    ...{ kind: 'part', id, name: id, image, state, app: id, from: [] },
  });
  const openInside = (run: (id: string) => { code: number; out: string; err: string }, more = {}) =>
    openPlugin(folder, {
      fields: more,
      seen: {
        part: [
          container('db', 'postgres:18'),
          container('proxy', 'caddy:2-alpine'),
          container('old', 'caddy:2', 'stopped'),
        ],
        machine: [],
      },
      run: (target) => run(target),
    } as Parameters<typeof openPlugin>[1]);

  test('reads the admin API without an open port', async () => {
    const asked: string[] = [];
    await using plugin = await openInside((id) => {
      asked.push(id);
      return { code: 0, err: '', out: `${JSON.stringify(config)}\n=====\n${metrics}\n=====\nv2.11.9 h1:abc=\n` };
    });
    expect(await plugin.test()).toEqual({ name: 'Caddy', version: '2.11.9' });
    const { route } = await plugin.collect();
    expect(route).toMatchObject([{ host: 'app.example.com', requests: 9, errors: 2, state: 'running' }]);
    expect(new Set(asked)).toEqual(new Set(['proxy']));
  });

  test('says when no Caddy answers, or the named one is not there', async () => {
    await using off = await openInside(() => ({ code: 1, out: '', err: 'refused' }));
    await expect(off.test()).rejects.toThrow('No connected container or machine has a Caddy');
    await using wrong = await openInside(() => ({ code: 0, out: '', err: '' }), { place: 'nowhere' });
    await expect(wrong.test()).rejects.toThrow('called nowhere');
  });
});

test('reads other ways to write a configuration', () => {
  const proxy = (dial: string, more: object = {}) => ({ handler: 'reverse_proxy', upstreams: [{ dial }], ...more });
  const server = (more: object) => ({ apps: { http: { servers: { one: more } } } });
  const sites = {
    listen: ['8.8.4.4:443'],
    routes: [
      {
        match: [{ host: ['shop.example.com'] }],
        handle: [
          proxy('crowdsec-bouncer:8080', { handle_response: [{}], rewrite: { method: 'GET', uri: '/check' } }),
          proxy('shop:8443', { transport: { protocol: 'http', tls: {} } }),
        ],
      },
      { match: [{ host: ['empty.example.com'] }], handle: [{ handler: 'static_response', body: 'ok' }] },
      {
        match: [{ host: ['login.example.com'] }],
        handle: [{ handler: 'authentication', providers: { authorizer: {} } }],
      },
    ],
  };
  expect(routesOf(server(sites), undefined, always)).toMatchObject([
    { id: 'shop.example.com', protection: 'none', target: 'https://shop:8443', reach: 'public' },
    { id: 'empty.example.com', state: 'running' },
    { id: 'login.example.com', protection: 'single' },
  ]);
  const port = server({ listen: [':8081'], routes: [{ handle: [proxy('app:80')] }] });
  expect(routesOf(port, '192.0.2.10', always)).toMatchObject([
    { name: 'Port 8081', host: '192.0.2.10:8081', encrypted: false },
  ]);
  expect(routesOf(port, undefined, always)).toEqual([]);
  expect(routesOf({}, undefined, always)).toEqual([]);
});

test('works with an empty configuration and without metrics', async () => {
  await using plugin = await open({ 'GET /config/': null, 'GET /metrics': reply(404) });
  expect(await plugin.collect()).toMatchObject({ route: [] });
});

test('says what is wrong', async () => {
  await using plugin = await open();
  plugin.break(reply(403, { error: 'host not allowed: 192.0.2.10:2019' }));
  await expect(plugin.test()).rejects.toThrow('origins');
  plugin.break(reply(200, '<html>'));
  await expect(plugin.test()).rejects.toThrow('There is no admin API');
  plugin.break('refused');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'refused' });
});
