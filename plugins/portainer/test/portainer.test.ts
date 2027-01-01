import { chunks, fixture, openPlugin, reply, series } from '@labstead/kit/test';
import { expect, it } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:9000', token: 'test' };
const answers = await fixture(new URL('fixtures/v2.json', import.meta.url));
const open = (more = {}, seen?: Record<string, object[]>) =>
  openPlugin(folder, { answers: { ...answers, ...more }, fields, ...(seen && { seen }) });

const DOCKER = '/api/endpoints/1/docker';
const LIST = `GET ${DOCKER}/containers/json?all=true`;
const ENVIRONMENTS = 'GET /api/endpoints?excludeSnapshots=true';
const container = (id: string, name: string, more: object = {}) => ({
  Id: id,
  Names: [`/${name}`],
  Image: `registry.example.com/${name}:1`,
  ImageID: `sha256:${id}`,
  Created: 1_798_800_000,
  Ports: [],
  Labels: {},
  State: 'running',
  Status: 'Up 5 minutes',
  ...more,
});
const inStack = (service: string, needs = '') => ({
  Labels: {
    'com.docker.compose.project': 'shop',
    'com.docker.compose.service': service,
    'com.docker.compose.depends_on': needs,
  },
});
const shop = [
  container('w1', 'shop-web-1', inStack('web', 'cache:service_started:false')),
  container('c1', 'shop-cache-1', inStack('cache')),
];
const stack = (more = {}) => ({
  Id: 7,
  Name: 'shop',
  Type: 2,
  EndpointId: 1,
  Status: 1,
  Env: [{ name: 'A', value: 'b' }],
  ...more,
});
const UPDATE = 'PUT /api/stacks/7?endpointId=1';
const file = { 'GET /api/stacks/7/file': { StackFileContent: 'services: {}\n' } };

it('shows a host with its apps and containers', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ version: '2.45.6', about: '1 Docker host' });
  const { platform, machine, app, part } = await plugin.collect('hosts');
  expect(platform).toMatchObject([{ id: '1', name: 'primary', state: 'online', version: '29.10.2' }]);
  expect(machine).toMatchObject([{ id: '1', name: 'nas', os: 'Debian', osVersion: '13', threads: 4 }]);
  expect(app).toHaveLength(3);
  const shown = app!.find(({ id }) => id === '1/shop/web');
  expect(shown).toMatchObject({ name: 'Caddy', space: 'shop', link: 'http://192.0.2.20:8088', cannot: [] });
  expect(app!.find(({ id }) => id === '1/broken')).toMatchObject({
    state: 'down',
    problem: 'Exit code 3',
    cannot: ['updateStack'],
  });
  expect(part).toHaveLength(5);
  const all = await plugin.collect('usage');
  expect(all.app!.find(({ id }) => id === '1/shop/web').memory).toBeGreaterThan(1_000_000);
});

it('leaves out a host that the Docker plugin shows, but not one of another Portainer', async () => {
  const known = (plugin: string) => ({
    part: [{ kind: 'part', id: 'x', name: 'x', containerId: 'c1', from: [{ plugin, connection: 'other', id: 'x' }] }],
  });
  await using twice = await open({ [LIST]: shop }, known('docker'));
  const { platform = [], app = [], part = [] } = await twice.collect('hosts');
  expect([platform, app, part]).toEqual([[], [], []]);
  await using other = await open({ [LIST]: shop }, known('portainer'));
  expect((await other.collect('hosts')).app).toHaveLength(1);
});

it('shows a host that is down, and leaves out clusters', async () => {
  const environment = (Id: number, Type: number, Status: number) => ({ Id, Type, Status, Name: `env-${Id}` });
  await using plugin = await open({
    [ENVIRONMENTS]: [environment(1, 1, 1), environment(2, 2, 2), environment(3, 7, 1)],
    [LIST]: reply(502, { message: 'Unable to proxy' }),
  });
  const { platform, machine, app } = await plugin.collect('hosts');
  expect(platform).toMatchObject([{ state: 'offline' }, { id: '2', name: 'env-2', state: 'offline' }]);
  expect(machine).toMatchObject([{ state: 'offline' }, { state: 'offline' }]);
  expect(app ?? []).toEqual([]);
});

it('starts what others need first and stops it last', async () => {
  const off = (one: object) => ({ ...one, State: 'exited', Status: 'Exited (0) 1 minute ago' });
  const did = (way: string) =>
    Object.fromEntries(['w1', 'c1'].map((id) => [`POST ${DOCKER}/containers/${id}/${way}`, '']));
  await using plugin = await open({
    [LIST]: shop,
    ...did('start'),
    ...did('stop'),
    ...did('restart'),
    [`GET ${DOCKER}/containers/w1/json`]: reply(404),
    [`GET ${DOCKER}/containers/c1/json`]: reply(404),
  });
  await plugin.collect('hosts');
  await plugin.act('stop', 'app:1/shop/web');
  await plugin.act('restart', 'part:1/shop-web-1');
  plugin.answer(LIST, shop.map(off));
  await plugin.act('start', 'app:1/shop/web');
  expect(plugin.changes.map(({ path }) => path!.replace(`${DOCKER}/containers/`, ''))).toEqual([
    'w1/stop',
    'c1/stop',
    'w1/restart',
    'c1/start',
    'w1/start',
  ]);
});

it('never stops Portainer through itself', async () => {
  await using plugin = await open({
    [LIST]: [container('p', 'portainer', { Image: 'portainer/portainer-ce:latest' })],
  });
  const { app } = await plugin.collect('hosts');
  expect(app).toMatchObject([{ cannot: ['stop', 'updateStack'] }]);
  await expect(plugin.act('stop', 'app:1/portainer')).rejects.toThrow();
  expect(plugin.changes).toEqual([]);
});

it('updates a stack from its file and from git', async () => {
  await using plugin = await open({
    [LIST]: shop,
    'GET /api/stacks': [stack()],
    'GET /api/stacks/7': series(stack({ Status: 3 }), stack()),
    ...file,
    [UPDATE]: {},
    'PUT /api/stacks/7/git/redeploy?endpointId=1': {},
  });
  await plugin.collect('hosts');
  await plugin.act('updateStack', '1/shop/web');
  plugin.answer('GET /api/stacks', [stack({ GitConfig: { ReferenceName: 'refs/heads/main', Authentication: null } })]);
  await plugin.act('updateStack', '1/shop/web');
  expect(plugin.changes).toMatchObject([
    { body: { stackFileContent: 'services: {}\n', env: [{ name: 'A', value: 'b' }], pullImage: true, prune: false } },
    {
      path: '/api/stacks/7/git/redeploy',
      body: { repositoryReferenceName: 'refs/heads/main', repositoryAuthentication: false, pullImage: true },
    },
  ]);
});

it('says why a stack could not start', async () => {
  await using plugin = await open({
    [LIST]: shop,
    'GET /api/stacks': [stack()],
    'GET /api/stacks/7': stack({ Status: 4, DeploymentStatus: [{ Status: 4, Message: 'no such image' }] }),
    ...file,
    [UPDATE]: {},
  });
  await plugin.collect('hosts');
  await expect(plugin.act('updateStack', '1/shop/web')).rejects.toThrow('no such image');
});

it('reads logs of a container', async () => {
  const line = '2027-01-01T10:00:00.000000000Z ready\n';
  const frame = new Uint8Array([1, 0, 0, 0, 0, 0, 0, line.length, ...new TextEncoder().encode(line)]);
  await using plugin = await open({
    [LIST]: shop,
    [`GET ${DOCKER}/containers/c1/logs?stdout=true&stderr=true&timestamps=true&follow=false&tail=10`]: chunks(frame),
  });
  await plugin.collect('hosts');
  expect(await plugin.lines('part', '1/shop-cache-1', { lines: 10 })).toMatchObject([
    { text: 'ready', time: Date.UTC(2027, 0, 1, 10) },
  ]);
});

it('says what is wrong', async () => {
  await using locked = await open({ [ENVIRONMENTS]: reply(401, { message: 'Invalid JWT token' }) });
  await expect(locked.test()).rejects.toMatchObject({ code: 'login' });
  await using other = await open({ 'GET /api/system/status': '<html></html>' });
  await expect(other.test()).rejects.toThrow('There is no Portainer 2.17 or newer at this address');
  await using empty = await open({ [ENVIRONMENTS]: [], 'GET /api/stacks': reply(403) });
  expect(await empty.test()).toMatchObject({ about: '0 Docker hosts' });
  expect((await empty.collect()).app ?? []).toEqual([]);
});
