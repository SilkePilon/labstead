import { type Answers, fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:81', user: 'alex@example.com', password: 'test' };
const recorded = await fixture(new URL('fixtures/v2.17.json', import.meta.url));
const open = (answers: Answers = {}) => openPlugin(folder, { answers: { ...recorded, ...answers }, fields });
const host = (more: object) => ({
  id: 9,
  enabled: true,
  domain_names: ['app.example.com'],
  forward_scheme: 'http',
  forward_host: '192.0.2.20',
  forward_port: 8080,
  access_list_id: 0,
  certificate_id: 0,
  advanced_config: '',
  meta: { nginx_online: true },
  ...more,
});

test('connects with a user that may only look', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({
    name: 'Nginx Proxy Manager',
    version: '2.17.1',
    cannot: ['turnOn', 'turnOff', 'renew'],
  });
  expect(await plugin.call('connect.session')).toMatchObject({ headers: { Authorization: expect.any(String) } });
  expect(plugin.sent.at(-1)).toMatchObject({ path: '/api/tokens', body: { identity: fields.user } });
});

test('lets an administrator and a user with rights change things', async () => {
  const me = (answer: object) => ({ 'GET /api/users/me?expand=permissions': answer });
  await using admin = await open(me({ roles: ['admin'] }));
  expect(await admin.test()).toMatchObject({ cannot: [] });
  await using user = await open(me({ roles: [], permissions: { proxy_hosts: 'manage', certificates: 'view' } }));
  expect(await user.test()).toMatchObject({ cannot: ['renew'] });
});

test('shows routes and certificates', async () => {
  await using plugin = await open();
  const { route, certificate } = await plugin.collect();
  expect(Object.fromEntries(route!.map((one) => [one.name, one]))).toMatchObject({
    'docs.home.example': { state: 'running', reach: 'local', protection: 'none', encrypted: false },
    'wiki.home.example': { target: 'http://web.home.example:80' },
    'gone.home.example': { state: 'stopped', cannot: ['turnOff'] },
    'photos.home.example': { protection: 'password', encrypted: true, cannot: ['turnOn'] },
    'old.home.example': { target: 'https://photos.home.example' },
    'Port 5432': { host: '192.0.2.10:5432', target: 'web.home.example:5432' },
  });
  expect(certificate).toMatchObject([
    { name: 'photos', hosts: ['photos.home.example'], expiresAt: Date.UTC(2027, 2, 2, 9, 0, 45), cannot: ['renew'] },
  ]);
});

test('knows broken hosts, single sign-on and lists without a password', async () => {
  await using plugin = await open({
    'GET /api/nginx/proxy-hosts': [
      host({ meta: { nginx_online: false, nginx_err: 'unknown directive' } }),
      host({ id: 10, domain_names: ['sso.example.com'], advanced_config: 'auth_request /authelia;' }),
      host({ id: 11, domain_names: ['home.example.com'], access_list_id: 2, advanced_config: 'auth_request off;' }),
    ],
    'GET /api/nginx/access-lists?expand=items': [{ id: 2, items: [] }],
  });
  const { route } = await plugin.collect('routes');
  expect(route).toMatchObject([
    { state: 'down' },
    { state: 'running', protection: 'single' },
    { name: 'home.example.com' },
    {},
    {},
  ]);
  expect(route![2].protection).toBeUndefined();
});

test('works with nothing in it and with a user that may see one list', async () => {
  const empty = Object.fromEntries(
    ['proxy-hosts', 'redirection-hosts', 'streams', 'certificates'].map((name) => [`GET /api/nginx/${name}`, []]),
  );
  await using plugin = await open({ ...empty, 'GET /api/nginx/access-lists?expand=items': reply(403) });
  expect(await plugin.collect()).toMatchObject({ route: [], certificate: [] });
});

test('turns an address off and on, and renews', async () => {
  await using plugin = await open({
    'POST /api/nginx/proxy-hosts/2/disable': true,
    'POST /api/nginx/proxy-hosts/3/enable': true,
    'POST /api/nginx/certificates/7/renew': {},
    'GET /api/nginx/certificates': [
      {
        id: 7,
        provider: 'letsencrypt',
        nice_name: '',
        domain_names: ['*.example.com'],
        expires_on: '2027-02-01 10:00:00',
      },
    ],
  });
  const { certificate } = await plugin.collect();
  expect(certificate).toMatchObject([{ name: '*.example.com', issuer: "Let's Encrypt", renews: true, cannot: [] }]);
  await plugin.act('turnOff', 'route:proxy-hosts/2/wiki.home.example');
  await plugin.act('turnOn', 'route:proxy-hosts/3/gone.home.example');
  await plugin.act('renew', 'certificate:7');
  expect(plugin.changes.map(({ method, path }) => `${method} ${path}`)).toEqual([
    'POST /api/nginx/proxy-hosts/2/disable',
    'POST /api/nginx/proxy-hosts/3/enable',
    'POST /api/nginx/certificates/7/renew',
  ]);
});

test('reads NPMplus, which keeps the token in a cookie', async () => {
  await using plugin = await open({
    'POST /api/tokens': { expires: '2027-01-02T09:00:00.000Z' },
    'GET /api/': { status: 'OK', setup: true, version: '2026-12-19-r1-2587d0b-2.15.1', password: true, oidc: false },
    'GET /api/nginx/proxy-hosts': [
      host({ npmplus_access_list_ids: [1], npmplus_auth_request: 'none' }),
      host({ id: 10, npmplus_access_list_ids: [], npmplus_auth_request: 'authelia' }),
      host({ id: 11, npmplus_access_list_ids: [], npmplus_auth_request: 'none' }),
    ],
  });
  expect(await plugin.call('connect.session')).toEqual({ ttl: '12h' });
  expect(await plugin.test()).toMatchObject({ name: 'NPMplus', version: '2026-12-19-r1' });
  const { route } = await plugin.collect('routes');
  expect(route!.slice(0, 3).map(({ protection }) => protection)).toEqual(['password', 'single', 'none']);
});

test('says what is wrong', async () => {
  await using wrong = await open({
    'POST /api/tokens': reply(400, { error: { message: 'Invalid email or password' } }),
  });
  await expect(wrong.call('connect.session')).rejects.toMatchObject({ code: 'login' });
  await using second = await open({ 'POST /api/tokens': { requires_2fa: true, challenge_token: 'x' } });
  await expect(second.call('connect.session')).rejects.toThrow('two factors');
  await using other = await open({ 'POST /api/tokens': '<html>' });
  await expect(other.call('connect.session')).rejects.toThrow('There is no Nginx Proxy Manager at this address');
  await using broken = await open({ 'GET /api/nginx/streams': { error: 'x' } });
  await expect(broken.collect('routes')).rejects.toThrow('not complete');
  broken.break('timeout');
  await expect(broken.test()).rejects.toMatchObject({ code: 'timeout' });
});
