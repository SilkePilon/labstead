import { bytes, defineKind, state, text } from '@labstead/sdk';
import { describe, expect, it } from 'vitest';
import { app, createLab, machine, part } from './lab.ts';

describe('checking fields', () => {
  it('repairs what is safe and leaves out the rest', () => {
    const lab = createLab();
    const { faults } = lab.give('docker', {
      machine: [
        machine('mini', {
          state: 'Online',
          cpu: '12.5',
          memoryUsed: 1000.4,
          diskUsed: 'lots',
          bootedAt: 1_767_225_600,
          rebootNeeded: 'false',
          hostnames: 'mini',
          color: 'red',
          arch: 'sparc',
        }),
      ],
    });
    const mini = lab.one('machine', 'mini');
    expect(mini).toMatchObject({
      state: 'online',
      cpu: 12.5,
      memoryUsed: 1000,
      rebootNeeded: false,
      hostnames: ['mini'],
    });
    expect(mini.bootedAt).toBe(1_767_225_600_000);
    expect(mini).not.toHaveProperty('diskUsed');
    expect(mini).not.toHaveProperty('color');
    expect(mini).not.toHaveProperty('arch');
    expect(faults).toContain('machine.color is not a field');
    expect(faults).toContain('machine.diskUsed needs a number, got "lots"');
    expect(faults.some((fault) => fault.startsWith('machine.arch needs one of'))).toBe(true);
  });

  it('survives anything a plugin can return', () => {
    const lab = createLab();
    const strange = [
      null,
      3,
      'x',
      [],
      {},
      { id: '' },
      { id: {} },
      { id: 'ok', name: 7, state: 'running', hosts: [[], null, 'a.example.com'] },
    ];
    lab.give('docker', { app: strange as never, nonsense: [{ id: 'a' }] });
    expect(lab.ids('app')).toEqual(['7']);
    expect(lab.one('app', '7').hosts).toEqual(['a.example.com']);
  });

  it('never keeps a script as link or a secret as value', () => {
    const lab = createLab();
    const kind = defineKind({
      ...{ id: 'vault', name: 'Vault', plural: 'Vaults', what: 'A vault', icon: 'lock', group: 'General' },
      fields: { code: { type: 'secret' } as never },
    });
    lab.items.learn([kind], 'vaults');
    lab.give('vaults', { vault: [{ id: 'v', code: 'hunter2' }], app: [app('a', { link: 'javascript:alert(1)' })] });
    expect(JSON.stringify([lab.one('vault', 'v'), lab.one('app', 'a')])).not.toMatch(/hunter2|javascript/);
  });

  it('gives a plugin its own kinds and protects the shared ones', () => {
    const lab = createLab();
    const pool = (own: string) =>
      defineKind({
        ...{ id: own, name: 'Pool', plural: 'Pools', what: 'A pool', icon: 'drop', group: 'Home', state: 'state' },
        fields: {
          state: state({ warm: ['Warm', 'ok'] }),
          note: text({ optional: true }),
          size: bytes({ optional: true }),
        },
      });
    lab.items.learn([pool('swimming'), pool('machine')] as never, 'pool');
    lab.give('pool', { swimming: [{ id: 'p', name: 'Pool', state: 'warm' }] });
    expect(lab.ids('swimming')).toEqual(['pool']);
    expect(lab.items.kind('machine')?.name).toBe('Machine');
  });
});

describe('sources together', () => {
  it('takes every field from the highest rank that has it', () => {
    const lab = createLab();
    lab.plugin('proxmox', { rank: { machine: 5 } });
    lab.give('docker', {
      machine: [machine('h', { name: 'mini', uuid: 'ab-cd-01', cpu: 80, os: 'Debian', memorySize: 4e9 })],
    });
    lab.give('proxmox', { machine: [machine('1', { name: 'vm-mini', uuid: 'ab-cd-01', cpu: 20, memorySize: 8e9 })] });
    expect(lab.one('machine', 'mini')).toMatchObject({ name: 'vm-mini', cpu: 20, os: 'Debian', memorySize: 8e9 });
    lab.connect('proxmox', { state: 'failed' });
    expect(lab.one('machine', 'mini')).toMatchObject({ cpu: 80 });
  });

  it('keeps a value and its maximum from one source', () => {
    const lab = createLab();
    lab.plugin('proxmox', { rank: { machine: 5 } });
    const both = { name: 'mini', uuid: 'ab-cd-01' };
    lab.give('proxmox', { machine: [{ ...both, id: '1', state: 'online', type: 'virtual', memorySize: 8e9 }] });
    lab.give('docker', { machine: [machine('h', { ...both, memoryUsed: 3e9, memorySize: 4e9 })] });
    expect(lab.one('machine', 'mini')).toMatchObject({ memoryUsed: 3e9, memorySize: 4e9 });
  });

  it('adds details only to things that exist', () => {
    const lab = createLab();
    lab.give('docker', { app: [app('a', { name: 'A', memory: 5 })] });
    lab.give(
      'docker',
      {
        app: [
          { id: 'a', memory: 9, version: '2.0' },
          { id: 'ghost', version: '1' },
        ],
      },
      { collector: 'more', details: true },
    );
    expect(lab.ids('app')).toEqual(['a']);
    expect(lab.one('app', 'a')).toMatchObject({ name: 'A', memory: 5, version: '2.0' });
    lab.give('docker', { app: [app('a', { name: 'A' }), app('ghost', { name: 'Ghost' })] });
    expect(lab.one('app', 'ghost')).toMatchObject({ name: 'Ghost', version: '1' });
    lab.give('docker', { app: [] }, { final: true });
    expect(lab.ids('app')).toEqual([]);
  });

  it('adds details from another plugin: by needed connection, by entity id and by identity', () => {
    const lab = createLab();
    lab.plugin('machines', { sees: ['machine'] });
    lab.give('kubernetes', {
      app: [app('tools/memos', { name: 'memos' })],
      machine: [machine('n', { name: 'mini', uuid: 'ab-cd-02' })],
    });
    lab.connect('argocd', { of: 'kubernetes' });
    lab.give('argocd', { app: [{ id: 'tools/memos', repo: 'https://git.example.com/a/b' }] }, { details: true });
    lab.give('machines', { machine: [{ id: 'mini', kernel: '6.1' }] }, { details: true });
    lab.give('beszel', { machine: [{ id: 'z9', uuid: 'AB-CD-02', temperature: 51 }] }, { details: true });
    expect(lab.one('app', 'memos')).toMatchObject({ repo: 'https://git.example.com/a/b' });
    expect(lab.one('app', 'memos').from.map(({ plugin }) => plugin)).toEqual(['kubernetes', 'argocd']);
    expect(lab.one('machine', 'mini')).toMatchObject({ kernel: '6.1', temperature: 51 });
  });

  it('lets the newest full list win between a watch and a collector', () => {
    const lab = createLab();
    lab.give('kubernetes', { part: [part('a'), part('b')] }, { collector: 'pods' });
    lab.give('kubernetes', { part: [part('a'), part('b')] }, { collector: 'watch' });
    lab.later(10);
    lab.give('kubernetes', { part: [part('a'), part('b')] }, { collector: 'pods' });
    lab.later(10);
    lab.give('kubernetes', { part: [part('a', { state: 'down' })] }, { collector: 'watch', final: true });
    expect(lab.ids('part')).toEqual(['a']);
    expect(lab.one('part', 'a').state).toBe('down');
  });

  it('lets two collectors each own a share of one kind', () => {
    const lab = createLab();
    const stat = (id: string) => ({ id, name: id, value: 1 });
    lab.give('jellyfin', { stat: [stat('movies')] }, { collector: 'library' });
    lab.give('jellyfin', { stat: [stat('queue')] }, { collector: 'queue' });
    lab.give('jellyfin', { stat: [stat('movies')] }, { collector: 'library' });
    expect(lab.ids('stat')).toEqual(['movies', 'queue']);
  });

  it('shows in cannot only what no source can do', () => {
    const lab = createLab();
    lab.plugin('proxmox', { abilities: { run: ['machine'] }, actions: [{ id: 'restart', on: 'machine' }] });
    lab.plugin('ssh', { abilities: { run: ['machine'] } });
    lab.give('proxmox', { machine: [machine('1', { uuid: 'ab-cd-03', name: 'vm', cannot: ['runner', 'restart'] })] });
    expect(lab.one('machine', 'vm').cannot).toEqual(['run', 'restart']);
    lab.give('ssh', { machine: [machine('s', { uuid: 'ab-cd-03' })] });
    expect(lab.one('machine', 'vm').cannot).toEqual(['restart']);
    expect(lab.items.view('machine', 'vm', 'proxmox')?.cannot).toEqual(['run', 'restart']);
  });

  it('changes an app in Git also when the account of its cluster may change nothing', () => {
    const lab = createLab();
    lab.plugin('kubernetes', { abilities: { setup: ['app'] }, actions: [{ id: 'restart', on: 'app' }] });
    lab.connect('kubernetes', { cannot: ['setup', 'restart'] });
    const app = (id: string, more: object = {}) => ({ id, name: id, state: 'running', ...more });
    const inGit = { gitops: 'films', repo: 'https://git.example.com/alex/homelab' };
    lab.give('kubernetes', { app: [app('films', inGit), app('docs')] });
    expect(lab.one('app', 'films').cannot).toEqual(['restart']);
    expect(lab.one('app', 'docs').cannot).toEqual(['setup', 'restart']);
  });
});

describe('things that no source sees', () => {
  it('says since when, keeps the last values and sends it once', () => {
    const lab = createLab();
    const both = { name: 'mini', uuid: 'ab-cd-09', cpu: 20 };
    lab.give('proxmox', { machine: [machine('1', both)], volume: [{ id: 'v', name: 'data', state: 'healthy' }] });
    lab.give('docker', { machine: [machine('h', both)] });
    lab.items.flush();
    lab.events.length = 0;
    lab.later(1000);
    lab.connect('proxmox', { state: 'failed' });
    expect(lab.one('machine', 'mini')).not.toHaveProperty('lost');
    expect(lab.one('volume', 'data')).toMatchObject({ lost: lab.clock.now, state: 'healthy' });
    const first = lab.clock.now;
    lab.later(5000);
    lab.connect('docker', { state: 'refused' });
    expect(lab.one('machine', 'mini')).toMatchObject({ lost: lab.clock.now, cpu: 20, state: 'online' });
    lab.later(60_000);
    lab.connect('proxmox', { state: 'failed', fault: 'again' });
    expect(lab.one('volume', 'data').lost).toBe(first);
    lab.connect('proxmox', { state: 'connecting' });
    expect(lab.one('volume', 'data').lost).toBe(first);
    lab.items.flush();
    expect(lab.events.map(({ kind }) => kind).sort()).toEqual(['machine', 'volume']);
    lab.connect('docker', { state: 'connected' });
    expect(lab.one('machine', 'mini')).not.toHaveProperty('lost');
    expect(lab.one('volume', 'data').lost).toBe(first);
  });

  it('never says it of things the server watches by itself', () => {
    const lab = createLab();
    lab.connect('docker');
    const check = { id: 'c', name: 'Web', state: 'running', up: 100 };
    lab.items.apply({
      ...{ plugin: 'checks', connection: 'checks', collector: 'run', details: false },
      items: { check: [check] },
    });
    lab.connect('docker', { state: 'failed' });
    expect(lab.one('check', 'web')).not.toHaveProperty('lost');
  });
});

describe('links between things', () => {
  it('turns local ids into ids of entities, also when the target comes later', () => {
    const lab = createLab();
    lab.give('docker', { part: [part('c1', { name: 'jellyfin-1', app: 'p/media', machine: 'host' })] });
    expect(lab.one('part', 'jellyfin-1').app).toBeUndefined();
    lab.give('docker', {
      app: [app('p/media', { name: 'Media', machines: ['host'] })],
      machine: [machine('host', { name: 'Mini PC' })],
    });
    expect(lab.one('part', 'jellyfin-1')).toMatchObject({ app: 'media', machine: 'mini-pc' });
    expect(lab.one('app', 'media').machines).toEqual(['mini-pc']);
    expect(lab.items.view('part', 'jellyfin-1', 'docker')).toMatchObject({ id: 'c1', app: 'p/media', machine: 'host' });
  });

  it('finds the target in other connections by needs, by entity id and by host name', () => {
    const lab = createLab();
    lab.plugin('system', { sees: ['machine'] });
    lab.give('kubernetes', {
      app: [app('tools/memos', { name: 'memos' })],
      machine: [machine('n1', { name: 'mini', hostnames: ['mini.lan'] })],
    });
    lab.connect('argocd', { of: 'kubernetes' });
    lab.give('argocd', { gitops: [{ id: 'argocd/memos', name: 'memos', app: 'tools/memos' }] });
    lab.give('system', { update: [{ id: 'u', name: 'Packages', machine: 'mini' }] });
    lab.give('beszel', { disk: [{ id: 'd', name: 'nvme0', machine: 'mini' }] });
    expect(lab.one('gitops', 'memos').app).toBe('memos');
    expect(lab.one('update', 'packages').machine).toBe('mini');
    expect(lab.one('disk', 'nvme0').machine).toBe('mini');
  });

  it('lets built-in parts of the server name every entity by its id', () => {
    const lab = createLab();
    lab.connect('docker');
    lab.give('docker', { app: [app('a', { name: 'Media' })], machine: [machine('h', { name: 'mini' })] });
    lab.core.plugins.loaded = ((id: string) => (id === 'docker' ? { entry: {}, plugin: {} } : undefined)) as never;
    const folder = { id: 'f', name: 'Films', size: 5, machine: 'mini', app: 'media' };
    lab.items.apply({
      plugin: 'space',
      connection: 'space',
      collector: 'scan',
      details: false,
      items: { folder: [folder] },
    });
    expect(lab.one('folder', 'films')).toMatchObject({ machine: 'mini', app: 'media' });
  });

  it('follows a target that gets another id', () => {
    const lab = createLab();
    lab.give('docker', { app: [app('a', { name: 'first', addresses: ['192.168.1.5:80'] })] });
    lab.later(1000);
    lab.give('portainer', {
      app: [app('b', { name: 'second' })],
      stat: [{ id: 's', name: 'Count', value: 1, app: 'b' }],
    });
    expect(lab.one('stat', 'count').app).toBe('second');
    lab.give('portainer', { app: [app('b', { name: 'second', addresses: ['192.168.1.5:80'] })] });
    expect(lab.one('stat', 'count').app).toBe('first');
  });

  const home = () => {
    const lab = createLab();
    for (const [number, name] of [
      [1, 'mini'],
      [2, 'nas'],
    ] as const)
      lab.give(`docker-${number}`, {
        machine: [
          machine('host', { name, hostnames: [name], ips: [`192.168.1.1${number}`], machineId: `aaaa000${number}` }),
        ],
        app: [
          app('jellyfin', { machines: ['host'], hosts: number === 1 ? ['movies.example.com'] : [] }),
          app('proxy', { machines: ['host'] }),
        ],
        part: [
          part('c1', { name: 'jellyfin', app: 'jellyfin', machine: 'host', ports: [{ inside: 8096, outside: 8100 }] }),
          part('c2', { name: 'proxy', app: 'proxy', machine: 'host', ports: [{ inside: 80, outside: 80 }] }),
        ],
      });
    return lab;
  };
  const route = (id: string, target: string, more = {}) => ({
    id,
    name: id,
    state: 'running',
    reach: 'private',
    host: `${id}.example.com`,
    target,
    ...more,
  });

  it('gives routes, checks and links their app by address', () => {
    const lab = home();
    lab.connect('caddy', { app: 'proxy-2' });
    lab.give('caddy', {
      route: [
        route('published', 'http://192.168.1.11:8100'),
        route('container', 'jellyfin:8096'),
        route('name', 'http://mini.lan:80'),
        route('local', 'localhost:8100'),
        route('elsewhere', '192.168.1.11:9999'),
      ],
    });
    expect(lab.one('route', 'published').app).toBe('jellyfin');
    expect(lab.one('route', 'container').app).toBe('jellyfin-2');
    expect(lab.one('route', 'name').app).toBe('proxy');
    expect(lab.one('route', 'local').app).toBe('jellyfin-2');
    expect(lab.one('route', 'elsewhere').app).toBeUndefined();
    lab.give('caddy', { stat: [{ id: 's', name: 'Requests', value: 3 }] });
    expect(lab.one('stat', 'requests').app).toBe('proxy-2');
    lab.give('kuma', {
      check: [{ id: '1', name: 'Films', state: 'running', up: 100, target: 'https://published.example.com' }],
    });
    expect(lab.one('check', 'films').app).toBe('jellyfin');
  });

  it('follows a port that moves to another app', () => {
    const lab = home();
    lab.give('kuma', { check: [{ id: '1', name: 'Films', state: 'running', up: 100, target: '192.168.1.11:8100' }] });
    expect(lab.one('check', 'films').app).toBe('jellyfin');
    lab.give(
      'docker-1',
      { part: [part('c9', { name: 'emby', app: 'proxy', machine: 'host', ports: [{ inside: 1, outside: 8100 }] })] },
      { final: true },
    );
    expect(lab.one('check', 'films').app).toBe('proxy');
  });

  it('finds apps and machines by address', () => {
    const { items } = home();
    expect(items.find('app', { address: 'http://192.168.1.12:8100/web' })?.id).toBe('jellyfin-2');
    expect(items.find('app', { address: 'https://movies.example.com' })?.id).toBe('jellyfin');
    expect(items.find('machine', { host: 'nas.local' })?.id).toBe('nas');
    expect(items.find('machine', { address: '192.168.1.11' })?.id).toBe('mini');
    expect(items.find('app', { source: { plugin: 'docker', connection: 'docker-2', id: 'proxy' } })?.id).toBe(
      'proxy-2',
    );
  });
});

describe('what leaves the store', () => {
  it('sends one small event with only what changed', () => {
    const lab = createLab();
    lab.give('docker', { app: [app('a', { cpu: 1 }), app('b', { cpu: 1 })] });
    lab.items.flush();
    lab.events.length = 0;
    lab.give('docker', { app: [app('a', { cpu: 2 }), app('b', { cpu: 1 })] });
    lab.give('docker', { app: [app('a', { cpu: 3 }), app('b', { cpu: 1 })] });
    lab.items.flush();
    expect(lab.events).toHaveLength(1);
    expect(lab.events[0]!.set.map(({ id }) => id)).toEqual(['a']);
    lab.items.flush();
    expect(lab.events).toHaveLength(1);
  });

  it('gives a sample for every answer, also when nothing changed', () => {
    const lab = createLab();
    lab.give('docker', { app: [app('a', { cpu: 1, memory: 2 })] });
    lab.items.flush();
    expect(lab.samples).toEqual([
      { kind: 'app', id: 'a', field: 'cpu', value: 1 },
      { kind: 'app', id: 'a', field: 'memory', value: 2 },
    ]);
    lab.samples.length = 0;
    lab.later(15_000);
    lab.give('docker', { app: [app('a', { cpu: 1, memory: 2 })] });
    lab.items.flush();
    expect(lab.samples).toHaveLength(2);
    lab.items.flush();
    expect(lab.samples).toHaveLength(2);
    expect(lab.one('app', 'a').seen).toBe(lab.clock.now);
  });
});
