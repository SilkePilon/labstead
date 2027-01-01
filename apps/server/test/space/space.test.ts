import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, link, mkdir, mkdtemp, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { SpaceNode } from '@labstead/protocol';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSpace } from '../../src/space/index.ts';
import { createStore } from '../../src/space/store.ts';
import { count, find, pack, plant, prune, unpack } from '../../src/space/tree.ts';
import { chunksOf, fakeCore, localShell, person } from './fakes.ts';

const DAY = 86_400_000;
const MB = 1e6;
let home = '';
beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'labstead-space-'));
});
afterAll(() => rm(home, { recursive: true, force: true }));

const put = async (root: string, path: string, megabytes: number, days = 0) => {
  const file = join(root, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, Buffer.alloc(Math.round(megabytes * MB), path));
  const time = (Date.now() - days * DAY) / 1000;
  await utimes(file, time, time);
  return file;
};
const disk = async (name: string) => {
  const root = join(home, name);
  await put(root, 'data/tv/Low Tide (2019)/Season 1/a.mkv', 9);
  await put(root, 'data/tv/Low Tide (2019)/Season 2/b.mkv', 4);
  await put(root, 'data/tv/Caminandes/c.mkv', 5);
  await put(root, 'data/movies/Sintel (2010)/sintel.mkv', 6);
  await put(root, 'data/photos/2024/one.jpg', 3);
  await put(root, 'appdata/sonarr/sonarr.db', 2);
  await put(root, 'appdata/sonarr/logs/sonarr.log.1', 1.5, 60);
  await put(root, 'appdata/sonarr/logs/sonarr.log', 1.5);
  await put(root, 'data/downloads/complete/new.mkv', 2);
  await put(root, 'cache/sonarr/x.bin', 1);
  return root;
};
const mountsOf =
  (root: string, used = 40 * MB, more = 'rw,relatime') =>
  () => [
    ['mount', 'ext4', '/dev/sda1', '/', root, more, String(2e12), String(used), String(2e12 - used), 'sda ', 'no'],
  ];
const mini = { kind: 'machine', id: 'mini', name: 'Mini', state: 'online', type: 'physical' };
const items = [
  mini,
  { kind: 'app', id: 'sonarr', name: 'Sonarr', logo: 'sonarr', machine: 'mini' },
  {
    kind: 'part',
    id: 'sonarr-1',
    app: 'sonarr',
    machine: 'mini',
    mounts: [
      { inside: '/tv', outside: 'DATA/data/tv' },
      { inside: '/config', outside: 'DATA/appdata/sonarr' },
      { inside: '/cache', outside: 'DATA/cache/sonarr' },
    ],
  },
  {
    kind: 'folder',
    id: 'series',
    name: 'Series',
    type: 'series',
    app: 'sonarr',
    path: '/tv',
    size: 1,
    items: 2,
    largest: [
      { name: 'Low Tide', size: 1, usedAt: 1.7e12 },
      { name: 'Caminandes', size: 1, inUse: true },
    ],
  },
] as never[];
const itemsIn = (root: string) => JSON.parse(JSON.stringify(items).replaceAll('DATA', root)) as never[];
const kid = (node: SpaceNode | undefined, name: string) => node?.kids?.find((one) => one.name === name);
const near = (bytes: number | undefined, megabytes: number) => {
  expect(bytes).toBeGreaterThan(megabytes * MB * 0.95);
  expect(bytes).toBeLessThan(megabytes * MB * 1.1 + 2e5);
};

describe('disk usage', () => {
  it('measures a disk and gives folders their meaning', async () => {
    const root = await disk('view');
    const fake = fakeCore({ items: itemsIn(root), mounts: mountsOf(root) });
    const space = createSpace(fake.core);
    const task = await fake.wait(space.scan());
    expect(task).toMatchObject({ state: 'done', note: '1 measured' });
    const [one] = await fake.call('space.roots', { depth: 3 });
    expect(one).toMatchObject({ id: `mini:${root}`, state: 'ready', total: 2e12 });

    const series = kid(one!.tree, 'Series')!;
    near(series.bytes, 18);
    expect(series).toMatchObject({ type: 'series', logo: 'sonarr', count: 2 });
    near(kid(series, 'Low Tide')!.bytes, 13);
    expect(kid(series, 'Low Tide')).toMatchObject({ used: 1.7e12 });
    expect(kid(kid(series, 'Low Tide'), 'Season 1')).toBeDefined();
    expect(kid(series, 'Caminandes')).toMatchObject({ live: true, used: null });
    near(kid(one!.tree, 'Movies')!.bytes, 6);
    near(kid(one!.tree, 'Photos')!.bytes, 3);
    const data = kid(one!.tree, 'App data')!;
    expect(kid(data, 'Sonarr')).toMatchObject({ app: 'sonarr', logo: 'sonarr' });
    near(kid(data, 'Sonarr')!.bytes, 4.5);
    expect(data.kids).toHaveLength(1);
    expect(kid(kid(one!.tree, 'Movies'), 'Sintel (2010)')).toBeDefined();
    expect(kid(kid(one!.tree, 'Downloads'), 'new.mkv')).toBeDefined();
    expect(kid(kid(one!.tree, 'Logs'), 'Old logs')).toMatchObject({ unused: true, count: 1 });
    const sum = one!.tree.kids!.reduce((total, node) => total + node.bytes, 0);
    near(sum, 35);

    const opened = await fake.call('space.open', { root: one!.id, id: series.id, depth: 1 });
    expect(opened.name).toBe('Series');
    expect(fake.applied.get('unused')).toMatchObject([{ type: 'logs', machine: 'mini', items: 1 }]);
    expect(fake.applied.get('job')).toMatchObject([
      { state: 'succeeded', enabled: true, runs: [{ result: 'succeeded' }] },
    ]);
    expect(fake.pages.get('space')!(person())).toMatchObject({ busy: false, roots: [{ state: 'ready' }] });
  });

  it('hides names from people who may only see status', async () => {
    const root = await disk('guest');
    await put(root, 'taxes/secret-plan/a.bin', 30);
    const fake = fakeCore({ items: itemsIn(root), mounts: mountsOf(root, 70 * MB) });
    await fake.wait(createSpace(fake.core).scan());
    const can = { ...person().me.can, logs: 'block', pages: 'block' } as const;
    const guest = person({ id: 'sam', level: 'guest', can, apps: ['jellyfin'] });
    const roots = await fake.call('space.roots', { depth: 4 }, guest);
    const text = JSON.stringify(roots[0]!.tree.kids);
    for (const word of ['taxes', 'secret', 'Low Tide', 'sonarr', 'Sintel']) expect(text).not.toContain(word);
    expect(text).toContain('Series');
    const owner = await fake.call('space.roots', { depth: 4 });
    const deep = kid(kid(owner[0]!.tree, 'Series'), 'Low Tide')!;
    await expect(fake.call('space.open', { root: roots[0]!.id, id: deep.id, depth: 2 }, guest)).rejects.toThrow(
      'not there',
    );
  });

  it('leaves sleeping disks alone unless somebody asks', async () => {
    const root = await disk('asleep');
    const sleeping = () => mountsOf(root)().map((row) => [...row.slice(0, -1), 'yes']);
    const fake = fakeCore({ items: itemsIn(root), mounts: sleeping });
    const space = createSpace(fake.core);
    await fake.wait(space.scan());
    expect(fake.ran).toEqual(['runner.run survey']);
    expect((await fake.call('space.roots', { depth: 1 }))[0]).toMatchObject({ state: 'asleep', scanned: null });
    await fake.wait(await fake.call('space.scan', { wake: true }));
    expect((await fake.call('space.roots', { depth: 1 }))[0]).toMatchObject({ state: 'ready' });
  });

  it('continues where a broken scan stopped', async () => {
    const root = await disk('stopped');
    let kill = true;
    const fake = fakeCore({
      items: itemsIn(root),
      mounts: mountsOf(root),
      shell: (input, signal) => {
        if (!kill || !input.includes('\nwalk </dev/null')) return localShell(input, signal);
        return spawn('sh', ['-c', `sh -s | sed '/\tunit\t/{p;q}' ; exit 9`.replaceAll('\t', '\\t')], {
          stdio: 'pipe',
          signal,
        });
      },
    });
    const space = createSpace(fake.core);
    const first = await fake.wait(space.scan());
    expect(first).toMatchObject({ state: 'failed' });
    expect(first.fault).toContain('stopped on Mini with code 9');
    const store = createStore({ ...fake.core.db, migrate() {} });
    const before = store.units.all(`mini:${root}`).map((unit) => unit.path);
    expect(before.length).toBeGreaterThan(1);
    kill = false;
    await fake.wait(space.scan());
    const [one] = await fake.call('space.roots', { depth: 2 });
    expect(one!.state).toBe('ready');
    near(kid(one!.tree, 'Series')!.bytes, 18);
    expect(store.units.all(`mini:${root}`)).toEqual([]);
  });

  it('tells what was added in a month and how fast a disk fills up', async () => {
    const root = await disk('month');
    let used = 34 * MB;
    let time = Date.now();
    const fake = fakeCore({ items: itemsIn(root), mounts: () => mountsOf(root, used)() });
    const space = createSpace(fake.core, () => time);
    for (const day of [0, 10, 20, 31]) {
      time = Date.now() + day * DAY;
      used = (34 + day) * MB;
      if (day === 20) await put(root, 'data/tv/Spring/new.mkv', 7);
      expect(await fake.wait(space.scan())).toMatchObject({ state: 'done' });
    }
    const [one] = await fake.call('space.roots', { depth: 2 });
    const series = kid(one!.tree, 'Series')!;
    near(series.added, 7);
    near(kid(series, 'Spring')!.added, 7);
    expect(kid(series, 'Caminandes')!.added).toBe(0);
    expect(time - one!.since!).toBeCloseTo(31 * DAY, -6);
    const rate = await fake.call('space.growth', { days: 90 });
    expect(rate.points).toHaveLength(4);
    expect(rate.perDay! / MB).toBeCloseTo(1, 1);
    expect(rate.fullIn).toBeNull();
  });

  it('works before the first scan with what plugins know', async () => {
    const nas = { ...mini, diskSize: 10e9, diskUsed: 6e9 };
    const movies = {
      kind: 'folder',
      id: 'm',
      name: 'Movies',
      type: 'movies',
      machine: 'mini',
      size: 4e9,
      items: 9,
      largest: [],
    };
    const fake = fakeCore({ items: [nas, movies] as never[] });
    createSpace(fake.core);
    const [one] = await fake.call('space.roots', { depth: 2 });
    expect(one).toMatchObject({ state: 'estimate', free: 4e9, scanned: null });
    expect(one!.tree.kids!.map((node) => [node.name, node.bytes])).toEqual([
      ['Movies', 4e9],
      ['Not measured yet', 2e9],
    ]);
  });
});

it('finds the machine of a folder through its volume and pool', async () => {
  const fake = fakeCore({
    items: [
      { ...mini, diskSize: 1e12, diskUsed: 3e11 },
      { ...mini, id: 'nas', name: 'NAS' },
      { kind: 'pool', id: 'tank', name: 'Tank', machine: 'nas', used: 7e12, size: 14e12 },
      { kind: 'volume', id: 'media', name: 'Media', pool: 'tank' },
      { kind: 'app', id: 'player', name: 'Player', machines: ['mini'] },
      { kind: 'folder', id: 'tv', name: 'Series', type: 'series', app: 'player', volume: 'media', size: 4e12 },
      { kind: 'folder', id: 'own', name: 'Cache', type: 'other', app: 'player', size: 1e11 },
    ] as never[],
  });
  createSpace(fake.core);
  const roots = await fake.call('space.roots', { depth: 1 });
  const names = roots.map(({ machine, tree }) => [machine, tree.kids!.map(({ name }) => name)]);
  expect(names).toEqual([
    ['nas', ['Series', 'Not measured yet']],
    ['mini', ['Not measured yet', 'Cache']],
  ]);
});

describe('unused data', () => {
  const copies = async (name: string) => {
    const root = await disk(name);
    const from = await put(root, 'data/downloads/complete/Sintel.2010.mkv', 53, 90);
    await cp(from, join(root, 'data/movies/Sintel (2010)/copy.mkv'));
    const same = await put(root, 'data/downloads/complete/other.mkv', 54, 90);
    await put(root, 'data/movies/other.mkv', 54);
    await utimes(from, (Date.now() - 90 * DAY) / 1000, (Date.now() - 90 * DAY) / 1000);
    await put(root, 'data/downloads/complete/album.zip', 55, 90);
    await put(root, 'data/downloads/scans/passport.pdf', 56, 90);
    await cp(join(root, 'data/downloads/scans/passport.pdf'), join(root, 'data/passport.pdf'));
    return { root, from, same };
  };

  it('finds downloads that are in the library and deletes exactly those', async () => {
    const { root, from, same } = await copies('clean');
    await symlink(join(root, 'data'), join(root, 'data/downloads/loop'));
    const fake = fakeCore({ items: itemsIn(root), mounts: mountsOf(root, 300 * MB) });
    await fake.wait(createSpace(fake.core).scan());
    const list = await fake.call('space.unused', {});
    const found = list.find((one) => one.type === 'downloads')!;
    expect(found).toMatchObject({ count: 1, name: 'Finished downloads', from: 'scan', returns: false });
    expect((await fake.call('space.paths', { id: found.id })).map((one) => one.path)).toEqual([from]);

    await expect(fake.call('space.clean', { ids: [found.id], bytes: 10 })).rejects.toThrow(
      'There is more to delete now',
    );
    const ids = list.map((one) => one.id);
    const tasks = await fake.call('space.clean', { ids, bytes: list.reduce((sum, one) => sum + one.bytes, 0) });
    const notes = [];
    for (const task of tasks) {
      expect(await fake.wait(task)).toMatchObject({ state: 'done' });
      notes.push(task.note);
    }
    expect(existsSync(from)).toBe(false);
    expect(existsSync(same)).toBe(true);
    expect(existsSync(join(root, 'data/movies/Sintel (2010)/copy.mkv'))).toBe(true);
    expect(existsSync(join(root, 'data/downloads/scans/passport.pdf'))).toBe(true);
    expect(existsSync(join(root, 'appdata/sonarr/logs/sonarr.log'))).toBe(true);
    expect(existsSync(join(root, 'appdata/sonarr/logs/sonarr.log.1'))).toBe(false);
    expect(await fake.call('space.unused', {})).toEqual([]);
    expect(notes.join()).toContain(from);
    const [one] = await fake.call('space.roots', { depth: 2 });
    near(one!.total - one!.free, 300 - 53 - 1.5);
  });

  it('keeps a download when its copy is gone or a client still has it', async () => {
    const { root, from } = await copies('twin');
    const fake = fakeCore({ items: itemsIn(root), mounts: mountsOf(root, 300 * MB) });
    const space = createSpace(fake.core);
    await fake.wait(space.scan());
    const found = (await fake.call('space.unused', {})).find((one) => one.type === 'downloads')!;
    await rm(join(root, 'data/movies/Sintel (2010)/copy.mkv'));
    const [task] = await fake.call('space.clean', { ids: [found.id], bytes: found.bytes });
    await fake.wait(task!);
    expect(existsSync(from)).toBe(true);

    const busy = { kind: 'download', id: 'd', name: 'Sintel (2010)', state: 'running', progress: 100 };
    const other = await copies('seeding');
    const again = fakeCore({
      items: [...itemsIn(other.root), busy] as never[],
      mounts: mountsOf(other.root, 300 * MB),
    });
    await again.wait(createSpace(again.core).scan());
    const types = (await again.call('space.unused', {})).map((one) => one.type);
    expect(types).toEqual(['logs']);
  });

  it('proves nothing on a disk that does not keep the time of use', async () => {
    const { root } = await copies('noatime');
    const fake = fakeCore({ items: itemsIn(root), mounts: mountsOf(root, 300 * MB, 'rw,noatime') });
    await fake.wait(createSpace(fake.core).scan());
    expect((await fake.call('space.unused', {})).map((one) => one.type)).toEqual(['logs']);
  });

  it('gives the data of plugins to the plugin', async () => {
    const images = { kind: 'unused', id: 'images', name: 'Unused images', type: 'images', size: 5e9, machine: 'mini' };
    const fake = fakeCore({ items: [mini, images] as never[] });
    createSpace(fake.core);
    await fake.call('space.clean', { ids: ['images'], bytes: 5e9 });
    expect(fake.acted).toEqual([{ action: 'remove', kind: 'unused', id: 'images', input: {} }]);
    await expect(fake.call('space.clean', { ids: ['nothing'], bytes: 5e9 })).rejects.toThrow('gone already');
  });
});

describe('the tree', () => {
  it('counts a linked file once, in the library', async () => {
    const root = join(home, 'links');
    const file = await put(root, 'downloads/complete/show.mkv', 8);
    await mkdir(join(root, 'tv/Show'), { recursive: true });
    await link(file, join(root, 'tv/Show/show.mkv'));
    const fake = fakeCore({ items: [mini] as never[], mounts: mountsOf(root, 8 * MB) });
    await fake.wait(createSpace(fake.core).scan());
    const [one] = await fake.call('space.roots', { depth: 2 });
    near(kid(one!.tree, 'Series')!.bytes, 8);
    expect(kid(one!.tree, 'Downloads')?.bytes ?? 0).toBeLessThan(1e5);
  });
  it('adds up two disks that show as one folder and stays small', () => {
    const node = (path: string, bytes: number) => ({ path, bytes, files: 1, entries: 1, changed: 5000 });
    const unit = (mount: string, size: number) => ({
      mount,
      shows: '/mnt/user',
      units: [
        {
          path: `${mount}/tv`,
          nodes: [node(`${mount}/tv`, size), node(`${mount}/tv/Show`, size)],
          files: [],
          links: [],
        },
      ],
    });
    const tree = plant([unit('/mnt/disk1', 100), unit('/mnt/disk2', 50)], 1);
    expect(tree.bytes).toBe(150);
    expect(find(tree, '/mnt/user/tv/Show')?.bytes).toBe(150);
    expect(unpack(pack(tree))).toEqual(tree);
    const wide = plant(
      [
        {
          mount: '/',
          shows: '/',
          units: [
            {
              path: '/',
              nodes: [node('/', 1e9), ...Array.from({ length: 20_000 }, (_, at) => node(`/folder ${at}`, 1000 + at))],
              files: [],
              links: [],
            },
          ],
        },
      ],
      1,
    );
    const small = prune(wide, 6000);
    expect(count(small)).toBeLessThanOrEqual(6001);
    expect(pack(small).length).toBeLessThan(120_000);
  });
  it('reads lines that arrive in pieces', async () => {
    const child = localShell('', undefined);
    const chunks: unknown[] = [];
    for await (const chunk of chunksOf(child, 'printf a; printf "b\\n"; exit 3')) chunks.push(chunk);
    expect(chunks.at(-1)).toEqual({ code: 3 });
  });
});
