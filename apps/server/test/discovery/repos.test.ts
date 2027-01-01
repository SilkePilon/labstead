import { definePlugin } from '@labstead/sdk';
import { describe, expect, it } from 'vitest';
import { createFinder } from '../../src/discovery/apps/finder.ts';
import type { App, Part } from '../../src/discovery/apps/rules.ts';
import { hostsOfRepos, knownPlace } from '../../src/discovery/repos/hosts.ts';
import { createRepoServices } from '../../src/discovery/repos/index.ts';
import { around, rulesOf, testHome } from './home.ts';

const quiet = { debug() {}, info() {}, warn() {}, error() {} };
const about = { about: '', what: '', group: 'Code' as const, git: { on: [] } as never };
const test = async () => {};
const token = { type: 'secret', label: 'Access token' } as const;
const fields = { address: { type: 'address', label: 'Address' }, token } as const;

const hub = definePlugin({
  ...about,
  id: 'hub',
  name: 'Hub',
  finds: [
    { git: ['hub.example', 'ssh.hub.example'] },
    { path: '/api/v3', probe: { path: '/api/v3/meta', header: 'x-hub' } },
  ],
  connect: { fields: { token, address: { type: 'address', label: 'API', default: 'https://api.hub.example' } }, test },
});
const lab = definePlugin({
  ...about,
  id: 'lab',
  name: 'Lab',
  finds: {
    git: ['lab.example', { match: 'altssh.lab.example', address: 'https://lab.example' }],
    images: ['lab/lab'],
    port: 80,
    probe: { path: '/api/v4/version', header: 'x-lab' },
  },
  connect: { fields, test },
});
const forge = definePlugin({
  ...about,
  id: 'forge',
  name: 'Forge',
  finds: {
    git: ['forge.example'],
    images: ['forge/forge'],
    port: 3000,
    probe: { path: '/api/v1/info', contains: 'forge' },
  },
  connect: { fields, test },
});
const azure = definePlugin({
  ...about,
  id: 'azure',
  name: 'Azure',
  finds: {
    git: [
      { match: 'dev.azure.example/{org}', address: 'https://dev.azure.example/{org}' },
      { match: 'ssh.dev.azure.example/v3/{org}', address: 'https://dev.azure.example/{org}' },
      { match: '{org}.studio.example', address: 'https://dev.azure.example/{org}' },
      { match: '*/{collection}/{project}/_git/{repo}', address: '{origin}/{collection}' },
    ],
  },
  connect: { fields, test },
});
const plain = definePlugin({
  ...about,
  id: 'plain',
  name: 'Git',
  finds: { git: ['*'] },
  connect: { fields: { ...fields, token: { ...token, optional: true } }, test },
});
const all = [hub, lab, forge, azure, plain];

const item = <T>(value: object): T =>
  ({ from: [], seen: 1, kind: 'app', name: (value as { id: string }).id, ...value }) as T;
const app = (value: object) => item<App>({ state: 'running', machines: ['mini'], ...value });
const part = (value: object) =>
  item<Part>({ kind: 'part', type: 'container', state: 'running', machine: 'mini', ...value });

type Web = Record<string, { headers?: Record<string, string>; text?: string; status?: number }>;
const world = (web: Web, more: { routes?: object[]; cluster?: boolean } = {}) => {
  const home = testHome(...all);
  const asked: string[] = [];
  const tools = {
    async ask(url: string) {
      asked.push(url);
      const found = web[url];
      return found ? { status: 200, headers: {}, text: '', ...found } : { status: 404, headers: {}, text: '' };
    },
    async knock(host: string, port: number) {
      const open = Object.keys(web).some((url) => {
        const { hostname, port: number, protocol } = new URL(url);
        return hostname === host && Number(number || (protocol === 'https:' ? 443 : 80)) === port;
      });
      return open ? ('open' as const) : ('closed' as const);
    },
  };
  const finder = createFinder({
    ...{ core: home.core, log: quiet, rules: () => rulesOf(...all), tell() {} },
    scene: () => ({
      around: around(),
      machines: [item({ kind: 'machine', id: 'mini', ips: ['192.0.2.11'] })],
      routes: (more.routes ?? []).map((route, index) => item({ kind: 'route', id: `r${index}`, ...route })),
    }),
    reach: async () => ({
      address: 'http://forge:3000',
      spot: { way: 'network', host: 'forge', port: 3000, secure: null },
    }),
    repos: createRepoServices({ core: home.core, log: quiet, tools }),
  });
  const managed = (...repos: string[]) => repos.map((repo, index) => app({ id: `app-${index}`, repo }));
  const list = () =>
    [...finder.entries.values()].map(({ id, name, address, apps, where }) => ({ id, name, address, apps, where }));
  return { home, finder, asked, managed, list };
};
const forgeAnswer = { text: '{"forge":"17.0.4"}' };

describe('Hosts of repositories', () => {
  it('puts SSH and HTTPS of one host together, and keeps ports and folders', () => {
    expect(
      hostsOfRepos([
        'git@git.example.com:alex/home.git',
        'https://git.example.com/git/alex/home.git',
        'https://git.example.com:8443/alex/home',
        'oci://registry.example.com/a/b',
      ]),
    ).toMatchObject([
      { host: 'git.example.com', scheme: 'https', folders: ['git'], apps: 2 },
      { host: 'git.example.com', port: '8443', scheme: 'https', folders: [], apps: 1 },
    ]);
  });
  it('does not guess to which of two services on one machine an SSH address belongs', () => {
    const repos = ['http://192.0.2.11:3000/a/b', 'http://192.0.2.11:3001/a/b', 'ssh://git@192.0.2.11:2222/a/b'];
    expect(hostsOfRepos(repos).map(({ port, apps }) => [port, apps])).toEqual([
      ['3000', 1],
      ['3001', 1],
      ['2222', 1],
    ]);
    expect(hostsOfRepos(repos.slice(1))).toMatchObject([{ port: '3001', apps: 2 }]);
  });
  it('knows services by their host, also over SSH', () => {
    const rules = rulesOf(...all);
    const place = (repo: string) => {
      const found = knownPlace(repo, rules);
      return found && [found.rules.entry.id, found.address];
    };
    expect(place('git@ssh.hub.example:alex/home')).toEqual(['hub', undefined]);
    expect(place('ssh://git@altssh.lab.example:443/group/sub/home.git')).toEqual(['lab', 'https://lab.example']);
    expect(place('https://forge.example/alex/home')).toEqual(['forge', 'https://forge.example']);
    for (const repo of [
      'https://alex@dev.azure.example/alex/Home%20Lab/_git/apps',
      'git@ssh.dev.azure.example:v3/alex/Home%20Lab/apps',
      'https://alex.studio.example/Home/_git/apps',
    ])
      expect(place(repo), repo).toEqual(['azure', 'https://dev.azure.example/alex']);
    expect(place('http://code.example.com:8080/Main/Home%20Lab/_git/apps')).toEqual([
      'azure',
      'http://code.example.com:8080/Main',
    ]);
    expect(place('https://hub.example.com/alex/home')).toBeUndefined();
    expect(place('https://myhub.example/alex/home')).toBeUndefined();
  });
});

describe('Git services of the apps', () => {
  it('lists several services at once and asks nobody it knows', async () => {
    const { home, finder, asked, managed, list } = world({});
    home.core.put(
      'app',
      managed(
        'https://hub.example/alex/a',
        'git@hub.example:alex/b',
        'https://lab.example/g/s/c',
        'https://forge.example/a/b',
      ),
    );
    await finder.review();
    expect(list()).toEqual([
      { id: 'hub@hub.example', name: 'Hub', address: undefined, apps: 2, where: 'git' },
      { id: 'lab@lab.example', name: 'Lab', address: 'https://lab.example', apps: 1, where: 'git' },
      { id: 'forge@forge.example', name: 'Forge', address: 'https://forge.example', apps: 1, where: 'git' },
    ]);
    expect(asked).toEqual([]);
  });
  it('asks an unknown host once what it is', async () => {
    const { home, finder, asked, managed, list } = world({
      'https://git.example.com/api/v4/version': { status: 200, headers: { 'x-lab': 'yes' } },
    });
    home.core.put('app', managed('https://git.example.com/group/sub/home.git'));
    await finder.review();
    const first = asked.length;
    expect(list()).toMatchObject([{ id: 'lab@git.example.com', address: 'https://git.example.com', apps: 1 }]);
    await finder.review();
    expect(asked).toHaveLength(first);
    expect(first).toBeLessThanOrEqual(3);
  });
  it('finds a service under a path, and the web address behind an SSH address', async () => {
    const { home, finder, managed, list } = world({
      'https://home.example.com/git/api/v1/info': forgeAnswer,
      'http://code.home.example:3000/api/v1/info': forgeAnswer,
      'https://hub.corp.example/api/v3/meta': { headers: { 'x-hub': '3.20' } },
    });
    home.core.put(
      'app',
      managed(
        'https://home.example.com/git/alex/home.git',
        'ssh://git@code.home.example:2222/alex/home.git',
        'git@ssh.hub.corp.example:alex/home.git',
      ),
    );
    await finder.review();
    expect(list()).toMatchObject([
      { id: 'forge@home.example.com/git', name: 'Forge', address: 'https://home.example.com/git' },
      { id: 'forge@code.home.example:3000', address: 'http://code.home.example:3000' },
      { id: 'hub@hub.corp.example/api/v3', address: 'https://hub.corp.example/api/v3' },
    ]);
  });
  it('offers plain git when nothing answers', async () => {
    const { home, finder, managed, list } = world({});
    home.core.put('app', managed('ssh://git@git.example.com:2222/srv/home.git', 'https://cgit.example.com/home.git'));
    await finder.review();
    expect(list()).toEqual(
      expect.arrayContaining([
        {
          id: 'plain@cgit.example.com',
          name: 'cgit.example.com',
          address: 'https://cgit.example.com',
          apps: 1,
          where: 'git',
        },
        {
          ...{ id: 'plain@git.example.com:2222', name: 'git.example.com', apps: 1, where: 'git' },
          address: 'ssh://git@git.example.com:2222',
        },
      ]),
    );
  });
});

describe('Chart repositories', () => {
  const index = { text: 'apiVersion: v1\nentries:\n  kured:\n    - version: 5.6.0\n' };
  it('are no git service, whatever says so', async () => {
    const charts = 'https://kubereboot.github.io/charts';
    const { home, finder, asked, list } = world({ [`${charts}/index.yaml`]: index });
    home.core.put('app', [
      app({ id: 'kured', repo: charts }),
      app({ id: 'named', repo: 'https://charts.example.com/stable', chart: 'named' }),
      app({
        id: 'source',
        repo: 'https://charts.example.org/a/b',
        repoPath: 'x',
        chartSource: 'https://charts.example.org/a/b',
      }),
      app({ id: 'oci', repo: 'oci://registry.example.com/charts/app' }),
    ]);
    await finder.review();
    expect(list()).toEqual([]);
    expect(asked.some((url) => /charts\.example|registry/.test(url))).toBe(false);
    const before = asked.length;
    await finder.review();
    expect(asked).toHaveLength(before);
  });
  it('do not count next to a real repository on the same host', async () => {
    const { home, finder, managed, list } = world({ 'https://code.example.com/charts/index.yaml': index });
    home.core.put('app', managed('https://code.example.com/charts', 'https://code.example.com/home.git'));
    await finder.review();
    expect(list()).toMatchObject([{ id: 'plain@code.example.com', apps: 1 }]);
  });
  it('do not hide the repository with the values of a chart', async () => {
    const { home, finder, list } = world({});
    home.core.put('app', [
      app({
        id: 'a',
        repo: 'https://forge.example/a/b',
        repoPath: 'values',
        chart: 'a',
        chartSource: 'https://a.example/c',
      }),
    ]);
    await finder.review();
    expect(list()).toMatchObject([{ id: 'forge@forge.example', apps: 1 }]);
  });
});

describe('An own server as the source of its apps', () => {
  const own = (more: object = {}) => [
    app({ id: 'forge', space: 'git', addresses: ['forge-http.git.svc.cluster.local:3000'], ...more }),
  ];
  const parts = [
    part({
      ...{ id: 'forge', name: 'forge', app: 'forge', image: 'forge/forge:1' },
      ports: [
        { inside: 3000, outside: 23000 },
        { inside: 22, outside: 2222 },
      ],
    }),
  ];
  const expectOne = async (repo: string, web: Web = {}, routes: object[] = []) => {
    const { home, finder, managed, list } = world(web, { routes });
    home.core.put('part', parts);
    home.core.put('app', [...own(), ...managed(repo, repo)]);
    await finder.review();
    expect(list(), repo).toMatchObject([{ id: 'forge@forge', apps: 2, where: 'container' }]);
    return { home, finder, list };
  };
  it('is one entry for every way to its repositories', async () => {
    await expectOne('http://192.0.2.11:23000/alex/home');
    await expectOne('ssh://git@192.0.2.11:2222/alex/home');
    await expectOne('http://forge-http.git.svc:3000/alex/home');
    await expectOne('git@forge-ssh.git.svc.cluster.local:alex/home.git');
    await expectOne('https://git.home.example/alex/home', {}, [
      { app: 'forge', host: 'git.home.example', encrypted: true },
    ]);
  });
  it('is recognized by its answer when its public name is not known', async () => {
    await expectOne('https://git.example.com/alex/home', {
      'https://git.example.com/api/v1/info': forgeAnswer,
      'http://forge:3000/api/v1/info': forgeAnswer,
    });
  });
  it('stays apart from another server with the same software', async () => {
    const { home, finder, managed, list } = world({
      'https://git.example.com/api/v1/info': { text: '{"forge":"16.0.0"}' },
      'http://forge:3000/api/v1/info': forgeAnswer,
    });
    home.core.put('part', parts);
    home.core.put('app', [...own(), ...managed('https://git.example.com/alex/home')]);
    await finder.review();
    expect(list().map(({ id }) => id)).toEqual(['forge@forge', 'forge@git.example.com']);
  });
  it('forgets the apps when they come from elsewhere', async () => {
    const { home, finder, list } = await expectOne('http://192.0.2.11:23000/alex/home');
    home.core.put('app', own(), ['app-0', 'app-1']);
    await finder.review();
    expect(list()[0]!.apps).toBeUndefined();
  });
});

describe('Connections', () => {
  it('belong to the service with the same host', async () => {
    const { home, finder, managed } = world({});
    home.core.put('app', managed('https://lab.example/a/b', 'https://hub.example/a/b'));
    await home.core.plugins.connect({ plugin: 'lab', fields: { address: 'https://git.example.com' }, from: 'user' });
    await home.core.plugins.connect({ plugin: 'hub', fields: { token: 'x' }, from: 'user' });
    await finder.review();
    const state = (id: string) => finder.connectionFor(finder.entries.get(id)!)?.plugin;
    expect(state('lab@lab.example')).toBeUndefined();
    expect(state('hub@hub.example')).toBe('hub');
    await home.core.plugins.connect({ plugin: 'lab', fields: { address: 'https://lab.example/' }, from: 'user' });
    expect(state('lab@lab.example')).toBe('lab');
  });
});
