import { type Answers, fixture, openPlugin, reply, type Sent } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'https://api.example.org', org: 'home', key: 'test' };
const recorded = await fixture(new URL('fixtures/v1.29.json', import.meta.url));
const open = (answers: Answers = {}) => openPlugin(folder, { answers: { ...recorded, ...answers }, fields });
const openMade = (answers: Answers) => openPlugin(folder, { answers, fields });
const empty = reply(400, { message: 'Validation error: At least one field must be provided for update' });
const forbidden = reply(403, { message: 'Key does not have permission perform this action' });
const list = (name: string, items: object[], total = items.length) => ({
  data: { [name]: items, pagination: { total, pageSize: 100, page: 1 } },
  success: true,
});
const target = (more: object = {}) => ({
  ...{ targetId: 1, siteId: 1, ip: '192.168.1.20', port: 80, method: 'http', enabled: true },
  ...{ healthStatus: 'unknown', siteOnline: true },
  ...more,
});
const resource = (resourceId: number, more: object = {}) => ({
  ...{ resourceId, name: `r${resourceId}`, fullDomain: `r${resourceId}.example.org`, ssl: true, sso: 0, enabled: true },
  targets: [target()],
  ...more,
});
const site = (siteId: number, more: object = {}) => ({
  siteId,
  name: `s${siteId}`,
  type: 'newt',
  resourceCount: 1,
  ...more,
});
const resources = 'GET /v1/org/home/resources';
const sites = 'GET /v1/org/home/sites';

test('shows what the real program answers', async () => {
  await using plugin = await open({ 'POST /v1/resource/1': empty });
  expect(await plugin.test()).toEqual({ name: 'Pangolin', about: '2 addresses', cannot: [] });
  const { route, tunnel } = await plugin.collect();
  expect(route).toMatchObject([
    { host: 'photos.example.com', state: 'running', protection: 'single', encrypted: true },
    { host: 'wiki.example.com', state: 'down', protection: 'none' },
  ]);
  expect(route![0].reach).toBeUndefined();
  expect(tunnel).toMatchObject([{ name: 'Home server', state: 'running', hosts: 1 }]);
});

test('knows states, ways to sign in and ports without a name', async () => {
  await using plugin = await openMade({
    [resources]: list('resources', [
      resource(1, { enabled: false }),
      resource(2, { targets: [target({ healthStatus: 'unhealthy' }), target({ siteId: 2, siteOnline: false })] }),
      resource(3, { targets: [target({ healthStatus: 'unhealthy' }), target()] }),
      resource(4, { pincodeId: 3 }),
      resource(5, { whitelist: 1, passwordId: 2 }),
      resource(6, {
        name: 'Database',
        fullDomain: null,
        proxyPort: 5432,
        targets: [target({ method: null, port: 5432 })],
      }),
      resource(7, { fullDomain: '*.apps.example.org', ssl: false }),
      resource(8, { fullDomain: null, proxyPort: null }),
    ]),
    [sites]: list('sites', [site(1, { newtVersion: '1.9.0' }), site(2), site(3, { status: 'pending' }), site(4)]),
  });
  const { route, tunnel } = await plugin.collect();
  expect(route).toMatchObject([
    { state: 'stopped', cannot: ['turnOff'] },
    { state: 'down', cannot: ['turnOn'] },
    { state: 'running', target: 'http://192.168.1.20:80' },
    { protection: 'password' },
    { protection: 'single' },
    { name: 'Database', host: 'api.example.org:5432', target: '192.168.1.20:5432' },
    { encrypted: false, host: '*.apps.example.org' },
  ]);
  expect(route![6].link).toBeUndefined();
  expect(tunnel).toMatchObject([
    { id: '1', state: 'running', connections: 1, version: '1.9.0' },
    { id: '2', state: 'down', connections: 0, problem: 'No connection to Pangolin' },
    { id: '4', state: 'stopped' },
  ]);
});

test('reads several pages, and works with nothing in it', async () => {
  const many = Array.from({ length: 130 }, (_, index) => resource(index + 1));
  await using plugin = await openMade({
    [resources]: ({ query }: Sent) =>
      list('resources', query?.page === 1 ? many.slice(0, 100) : many.slice(100), many.length),
    [sites]: list('sites', []),
    'POST /v1/resource/1': empty,
  });
  expect(await plugin.test()).toMatchObject({ about: '130 addresses' });
  await using none = await openMade({ [resources]: list('resources', []), [sites]: list('sites', []) });
  expect(await none.test()).toMatchObject({ cannot: [] });
  expect(await none.collect()).toMatchObject({ route: [], tunnel: [] });
});

test('turns an address off and on', async () => {
  await using plugin = await open({ 'POST /v1/resource/1': { success: true } });
  await plugin.collect();
  await plugin.act('turnOff', 'route:1');
  await plugin.act('turnOn', 'route:1');
  expect(plugin.changes.map(({ path, body }) => [path, body])).toEqual([
    ['/v1/resource/1', { enabled: false }],
    ['/v1/resource/1', { enabled: true }],
  ]);
});

test('says what is wrong', async () => {
  await using reader = await open({ 'POST /v1/resource/1': forbidden });
  expect(await reader.test()).toMatchObject({ cannot: ['turnOn', 'turnOff'] });
  reader.break(forbidden);
  await expect(reader.test()).rejects.toThrow('needs List Resources and List Sites');
  reader.break(reply(401, { message: 'Invalid API key' }));
  await expect(reader.test()).rejects.toMatchObject({ code: 'login' });
  reader.break(reply(404));
  await expect(reader.test()).rejects.toThrow('There is no integration API');
  reader.break(reply(200, '<html>'));
  await expect(reader.test()).rejects.toThrow('There is no integration API');
  reader.break('timeout');
  await expect(reader.test()).rejects.toMatchObject({ code: 'timeout' });
});
