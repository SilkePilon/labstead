import { createServer, type Server } from 'node:http';
import { type AddressInfo, connect } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createFinder } from '../../src/discovery/apps/finder.ts';
import { fitsImage, readImage } from '../../src/discovery/apps/images.ts';
import { findSpots, joinable, writeAddress } from '../../src/discovery/apps/places.ts';
import { reach } from '../../src/discovery/apps/reach.ts';
import { type App, matchApp, type Part } from '../../src/discovery/apps/rules.ts';
import { findOwnPart, lookAround } from '../../src/discovery/around.ts';
import { fitFields } from '../../src/discovery/creds.ts';
import { onlyInside } from '../../src/host/net/inside.ts';
import { around, films, rulesOf, shield, sync, testHome } from './home.ts';

const item = <T>(value: object): T =>
  ({ from: [], seen: 1, kind: 'app', name: (value as { id: string }).id, ...value }) as T;
const app = (value: object) => item<App>({ state: 'running', machines: ['mini'], ...value });
const part = (value: object) =>
  item<Part>({ kind: 'part', type: 'container', state: 'running', machine: 'mini', ...value });
const machine = item<never>({ kind: 'machine', id: 'mini', ips: ['192.0.2.11'] });
const quiet = { debug() {}, info() {}, warn() {}, error() {} };

const servers: Server[] = [];
const serve = async (answer: (path: string) => [number, string]) => {
  const server = createServer((request, response) => {
    const [status, text] = answer(request.url ?? '');
    response.writeHead(status).end(text);
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return (server.address() as AddressInfo).port;
};
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

describe('Images', () => {
  it('reads names with registries, tags and digests', () => {
    expect(readImage('docker.io/library/traefik:v3@sha256:abc')).toEqual({ registry: 'docker.io', path: 'traefik' });
    expect(readImage('localhost:5000/films/server:1')).toEqual({ registry: 'localhost:5000', path: 'films/server' });
  });
  it('finds the same image in every registry, and no other one', () => {
    expect(fitsImage('ghcr.io/linuxserver/films:latest', 'lscr.io/linuxserver/films')).toBe(true);
    expect(fitsImage('public.ecr.aws/docker/library/traefik:3', 'traefik')).toBe(true);
    expect(fitsImage('someone/traefik', 'traefik')).toBe(false);
    expect(fitsImage('films/server-tools', 'films/server')).toBe(false);
    expect(fitsImage(undefined, 'films/server')).toBe(false);
  });
});

describe('Matching', () => {
  const rules = rulesOf(films, shield);
  it('looks at every container of an app', () => {
    const parts = [part({ id: 'db', image: 'postgres:18' }), part({ id: 'web', image: 'films/server:12' })];
    const [match] = matchApp(app({ id: 'cinema' }), parts, rules);
    expect(match).toMatchObject({ rules: { entry: { id: 'films' } }, part: { id: 'web' } });
  });
  it('knows a chart', () => {
    expect(matchApp(app({ id: 'cinema', chart: 'films' }), [], rules)).toHaveLength(1);
    expect(matchApp(app({ id: 'cinema', chart: 'filmstrip' }), [], rules)).toHaveLength(0);
  });
});

describe('Places', () => {
  const [match] = matchApp(
    app({ id: 'cinema', addresses: ['192.0.2.11:18096'] }),
    [
      part({
        id: 'films',
        image: 'films/server',
        networks: ['media'],
        ports: [
          { inside: 8096, outside: 18096 },
          { inside: 1900, outside: 1900, protocol: 'udp' },
        ],
      }),
    ],
    rulesOf(films),
  );
  const own = (networks: string[]) => part({ id: 'site', networks });

  it('prefers a shared container network, then the published port', () => {
    const spots = findSpots(match!, { around: around(), own: own(['media']), machines: [machine], routes: [] });
    expect(spots.map(({ way, host, port }) => `${way} ${host}:${port}`)).toEqual([
      'network films:8096',
      'port 192.0.2.11:18096',
      'port 172.18.0.1:18096',
    ]);
  });
  it('never takes the website of an app for its database', () => {
    const [rules] = rulesOf(shield);
    const store = { ...rules!, finds: [{ images: ['postgres'], port: 5432 }] };
    const all = app({ id: 'crm', addresses: ['crm.office.svc:3000', 'crm-db.office.svc:5432'], platform: 'k3s' });
    const [found] = matchApp(all, [part({ id: 'db', type: 'pod', image: 'postgres:18', platform: 'k3s' })], [store]);
    const routes = [item<never>({ kind: 'route', id: 'crm', app: 'crm', host: 'crm.example.com' })];
    const scene = {
      around: around({ cluster: true }),
      own: part({ id: 'site', platform: 'k3s' }),
      machines: [],
      routes,
    };
    const named = (web: boolean) => findSpots(found!, scene, web).map(({ host, port }) => `${host}:${port}`);
    expect(named(false)).toEqual(['crm-db.office.svc:5432']);
    expect(named(true)).toContain('crm.office.svc:3000');
  });
  it('offers to join a network only when there is one to join', () => {
    const scene = { around: around(), machines: [machine], routes: [] };
    expect(joinable(match!, { ...scene, own: own(['bridge']) })).toBe('media');
    expect(joinable(match!, { ...scene, own: own(['media']) })).toBeUndefined();
    expect(joinable(match!, scene)).toBeUndefined();
  });
  it('uses the service in a cluster and the name of the proxy', () => {
    const pods = [
      part({ id: 'films-1', type: 'pod', platform: 'k', image: 'films/server', ports: [{ inside: 8096 }] }),
    ];
    const [inside] = matchApp(
      app({ id: 'cinema', platform: 'k', addresses: ['films.media.svc:80'] }),
      pods,
      rulesOf(films),
    );
    const routes = [
      item<never>({ kind: 'route', id: 'r', app: 'cinema', host: 'films.home.example', encrypted: true }),
    ];
    const me = { ...own([]), platform: 'k' } as Part;
    const spots = findSpots(inside!, { around: around({ cluster: true }), own: me, machines: [], routes });
    expect(spots).toEqual([
      { way: 'cluster', host: 'films.media.svc', port: 80, secure: null },
      { way: 'proxy', host: 'films.home.example', port: 443, secure: true },
    ]);
  });
  it('goes through the cluster from outside, and keeps the addresses that work from here', () => {
    const pods = [part({ id: 'films-1', type: 'pod', platform: 'k', image: 'films/server' })];
    const addresses = ['films.media:80', 'films.media.svc:80', 'films.media.svc.cluster.local:80', '10.43.1.9:80'];
    const [outside] = matchApp(app({ id: 'cinema', platform: 'k', addresses }), pods, rulesOf(films));
    const routes = [item<never>({ kind: 'route', id: 'r', app: 'cinema', host: '192.0.2.11:30080' })];
    expect(
      findSpots(outside!, { around: around(), machines: [], routes }).map(({ way, host }) => `${way} ${host}`),
    ).toEqual(['tunnel films.media.svc', 'proxy 192.0.2.11']);
  });
  it('goes through Docker when no port is published', () => {
    const closed = part({ id: 'films', name: 'Films', image: 'films/server', machine: 'nas', networks: ['media'] });
    const [far] = matchApp(app({ id: 'cinema' }), [closed], rulesOf(films));
    const spots = findSpots(far!, { around: around(), own: own([]), machines: [machine], routes: [] });
    expect(spots).toEqual([{ way: 'tunnel', host: 'films', port: 8096, secure: null }]);
  });
  it('writes addresses the way each kind of connection wants them', () => {
    const spot = { way: 'port' as const, host: '2001:db8::1', port: 443, secure: true };
    expect(writeAddress(spot, 'http', '/base/', true)).toBe('https://[2001:db8::1]/base');
    expect(writeAddress({ ...spot, host: 'mini', port: 1883 }, 'mqtt')).toBe('mqtt://mini:1883');
  });
  it('knows its own container', () => {
    const parts = [
      part({ id: 'a', name: 'a', image: 'x' }),
      part({ id: 'b', name: 'b', from: [{ id: 'abcdef123456ff', plugin: 'engine', connection: 'e' }] }),
    ];
    expect(findOwnPart(around(), parts, /none/)?.id).toBe('b');
    expect(findOwnPart(around({ container: false }), parts, /x/)).toBeUndefined();
  });
  it('reads where it runs', () => {
    const files: Record<string, string> = {
      '/proc/self/mountinfo': `1 2 /var/lib/docker/containers/${'a'.repeat(64)}/hostname /etc/hostname`,
      '/proc/self/uid_map': '         0     100000      65536',
      '/proc/net/route': 'Iface Destination Gateway\neth0 00000000 010012AC 0003',
    };
    const seen = lookAround({ read: (path) => files[path], exists: (path) => path === '/.dockerenv', variables: {} });
    expect(seen).toMatchObject({
      container: true,
      cluster: false,
      mapped: true,
      guarded: false,
      gateway: '172.18.0.1',
      ids: ['a'.repeat(64)],
    });
  });
});

describe('Probes', () => {
  const find = rulesOf(films)[0]!.finds[0]!;
  it('only accepts the right product and keeps the order of preference', async () => {
    const other = await serve(() => [200, 'hello']);
    const right = await serve((path) => (path === '/info' ? [200, '{"product":"films"}'] : [404, '']));
    const spots = [other, right].map((port) => ({ way: 'port' as const, host: '127.0.0.1', port, secure: null }));
    expect(await reach(spots, find, 'http')).toMatchObject({ address: `http://127.0.0.1:${right}` });
    expect(await reach(spots.slice(0, 1), find, 'http')).toBeNull();
  });
  it('knocks when the service does not speak HTTP', async () => {
    const port = await serve(() => [200, '']);
    const spot = { way: 'port' as const, host: '127.0.0.1', port, secure: null };
    expect(await reach([spot], find, 'mqtt')).toMatchObject({ address: `mqtt://127.0.0.1:${port}` });
  });
});

describe('Tunnels', () => {
  const find = rulesOf(films)[0]!.finds[0]!;
  const spots = [
    { way: 'tunnel' as const, host: 'films.media.svc', port: 80, secure: null },
    { way: 'port' as const, host: '127.0.0.1', port: 0, secure: null },
  ];
  it('asks through the tunnel, and takes another address when it is closed', async () => {
    const port = await serve(() => [200, '{"product":"films"}']);
    const open = async () => connect(port, '127.0.0.1');
    expect(await reach(spots, find, 'http', open)).toMatchObject({ address: 'http://films.media.svc' });
    expect(await reach(spots.slice(0, 1), find, 'mqtt', open)).toMatchObject({ address: 'mqtt://films.media.svc:80' });
    const other = [spots[0]!, { ...spots[1]!, port }];
    const closed = () => Promise.reject(new Error('closed'));
    expect(await reach(other, find, 'http', closed)).toMatchObject({ address: `http://127.0.0.1:${port}` });
  });
  it('keeps the sentence for an app that nobody can reach from here', async () => {
    const home = testHome(films);
    const finder = createFinder({
      ...{ core: home.core, log: quiet, rules: () => rulesOf(films), tell() {} },
      scene: () => ({ around: around(), machines: [], routes: [] }),
    });
    Object.assign(home.core.plugins, { open: () => Promise.reject(onlyInside('forward')) });
    home.core.put('app', [app({ id: 'cinema', addresses: ['films.media.svc:80'] })]);
    home.core.put('part', [part({ id: 'films-1', type: 'pod', app: 'cinema', image: 'films/server' })]);
    await finder.review();
    const [entry] = [...finder.entries.values()];
    expect(entry!.address).toBeUndefined();
    expect(entry!.closed).toMatch(/^Only reachable inside the cluster\. Allow port-forward/);
  });
});

describe('Finder', () => {
  const made = () => {
    const home = testHome(films, shield, sync);
    const looks: string[] = [];
    const finder = createFinder({
      ...{ core: home.core, log: quiet, rules: () => rulesOf(films, shield, sync), tell() {} },
      scene: () => ({ around: around(), machines: [], routes: [] }),
      reach: async (_spots, rule) => {
        looks.push(String(rule.images?.[0]));
        return { address: 'http://films:8096', spot: { way: 'network', host: 'films', port: 8096, secure: null } };
      },
    });
    home.core.put('app', [app({ id: 'cinema' }), app({ id: 'old', state: 'stopped' })]);
    home.core.put('part', [
      part({ id: 'web', app: 'cinema', image: 'films/server' }),
      part({ id: 'o', app: 'old', image: 'shield' }),
    ]);
    return { home, finder, looks };
  };
  it('lists running apps once, with what is still needed', async () => {
    const { finder, looks } = made();
    await finder.review();
    await finder.review();
    expect(looks).toEqual(['films/server']);
    const [entry] = [...finder.entries.values()];
    expect(entry).toMatchObject({ id: 'films@cinema', address: 'http://films:8096', where: 'container' });
    expect(finder.needsOf(entry!)).toEqual(['token']);
  });
  it('looks again after a change and forgets what is gone', async () => {
    const { home, finder, looks } = made();
    await finder.review();
    home.core.put('part', [part({ id: 'web', app: 'cinema', image: 'films/server', networks: ['new'] })]);
    await finder.review();
    expect(looks).toHaveLength(2);
    home.core.put('app', [], ['cinema']);
    await finder.review();
    expect(finder.entries.size).toBe(0);
  });
  it('finds the service with the repository of the apps', async () => {
    const { home } = made();
    const code = { ...films, id: 'code', name: 'Code', finds: { git: ['code.example'] } };
    const finder = createFinder({
      ...{ core: home.core, log: quiet, rules: () => rulesOf(code), tell() {} },
      scene: () => ({ around: around(), machines: [], routes: [] }),
    });
    home.core.put('app', [
      app({ id: 'a', repo: 'https://code.example/alex/homelab.git' }),
      app({ id: 'b', repo: 'git@code.example:alex/homelab' }),
      app({ id: 'c', repo: 'https://other.example/alex/homelab' }),
    ]);
    await finder.review();
    expect([...finder.entries.values()]).toMatchObject([{ id: 'code@code.example', where: 'git', apps: 2 }]);
    home.core.put('app', [], ['a', 'b']);
    await finder.review();
    expect(finder.entries.size).toBe(0);
  });
  it('sees that an app is already connected', async () => {
    const { home, finder } = made();
    await finder.review();
    const entry = finder.entries.get('films@cinema')!;
    expect(finder.connectionFor(entry)).toBeUndefined();
    await home.core.plugins.connect({ plugin: 'films', fields: { address: 'http://films:8096' }, from: 'user' });
    expect(finder.connectionFor(entry)?.plugin).toBe('films');
  });
});

describe('Fields of a connection', () => {
  const entryOf = (fields: object) => rulesOf({ ...films, connect: { fields, test: async () => {} } })[0]!.entry;
  it('puts a key where the plugin wants it', () => {
    const given = { address: 'http://a', key: 'k', username: 'alex', password: 'p' };
    const secret = { type: 'secret', label: 'x' };
    expect(fitFields(entryOf({ url: { type: 'address', label: 'Address' }, apiKey: secret }), given).fields).toEqual({
      url: 'http://a',
      apiKey: 'k',
    });
    expect(fitFields(entryOf({ user: { type: 'text', label: 'User name' }, password: secret }), given).fields).toEqual({
      user: 'alex',
      password: 'p',
    });
    expect(fitFields(entryOf({ token: secret }), { password: 'p' }).fields).toEqual({ token: 'p' });
    expect(
      fitFields(entryOf({ token: secret, more: { type: 'text', label: 'More', optional: true } }), {}).missing,
    ).toEqual(['token']);
  });
});
