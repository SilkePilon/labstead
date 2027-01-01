import type { Board } from '@labstead/protocol';
import { describe, expect, it } from 'vitest';
import { createMaker, createPageAdder, refreshPages } from '../../src/discovery/pages/maker.ts';
import { shelf } from '../../src/discovery/pages/shelf.ts';
import { engine, films, shield, testHome } from './home.ts';

const GB = 1e9;
type Things = Record<string, Record<string, unknown>[]>;
const named = (id: string, more: object = {}): Record<string, unknown> & { id: string } => ({ id, name: id, ...more });
const host = (id: string, more: object = {}) =>
  named(id, {
    state: 'online',
    cpu: 9,
    memoryUsed: 4 * GB,
    memorySize: 16 * GB,
    diskUsed: 90 * GB,
    diskSize: 500 * GB,
    ...more,
  });
const many = (count: number, make: (index: number) => ReturnType<typeof named>) =>
  Array.from({ length: count }, (_, index) => make(index));
const appsOf = (count: number) =>
  many(count, (index) => named(`app-${index}`, { state: 'running', memory: index * 1e6 }));
const partsOf = (count: number) => many(count, (index) => named(`part-${index}`, { app: `app-${index}` }));
const statsOf = (...ids: string[]) => ids.map((id) => named(`${id}/files`, { app: id, value: 4 }));

const homes: Record<string, Things> = {
  nothing: {},
  docker: { machine: [host('mini')], app: appsOf(3), part: partsOf(3), check: appsOf(2).map(({ id }) => named(id)) },
  nas: {
    machine: [host('nas', { shape: 'nas', temperature: 41 })],
    app: appsOf(60),
    part: partsOf(70),
    check: appsOf(40).map(({ id }) => named(id)),
    pool: [named('tank', { machine: 'nas', used: 9e12, size: 16e12 })],
    disk: many(6, (index) => named(`disk-${index}`, { machine: 'nas', lifeLeft: 90 })),
    volume: many(8, (index) => named(`share-${index}`, { pool: 'tank', used: 1e12, size: 16e12 })),
    unused: [named('images', { size: 40 * GB })],
    update: many(5, (index) => named(`update-${index}`, { app: `app-${index}` })),
    stat: statsOf('app-5', 'app-9'),
  },
  cluster: {
    platform: [named('cluster', { shared: true })],
    machine: many(5, (index) => host(`node-${index}`, { platform: 'cluster', temperature: 50 })),
    app: appsOf(30),
    part: many(50, (index) => named(`part-${index}`, { restarts: index === 4 ? 3 : 0 })),
    check: appsOf(20).map(({ id }) => named(id)),
    gitops: appsOf(30).map(({ id }) => named(id)),
    change: many(12, (index) => named(`change-${index}`)),
    volume: many(10, (index) => named(`volume-${index}`, { app: 'app-1', copies: 3, used: GB, size: 9 * GB })),
  },
  guests: {
    machine: [host('pve', { temperature: 48 }), ...many(7, (index) => host(`guest-${index}`, { host: 'pve' }))],
    disk: [named('nvme', { machine: 'pve', lifeLeft: 97 })],
  },
  mixed: {
    machine: [host('mini', { temperature: 50 }), host('nas', { shape: 'nas' }), host('pi')],
    app: appsOf(24),
    part: partsOf(30),
    check: appsOf(18).map(({ id }) => named(id)),
    pool: [named('tank', { machine: 'nas', used: 9e12, size: 16e12 })],
    light: many(14, (index) => named(`light-${index}`, { room: `Room ${index % 5}` })),
    sensor: many(9, (index) => named(`sensor-${index}`, { type: 'temperature', value: 20, battery: 80 })),
    site: [named('blog', { visitors: 12 })],
    stream: [named('film', { state: 'playing' })],
    update: [named('update', { app: 'app-1' })],
    stat: statsOf('app-1', 'app-2', 'app-3'),
  },
};
const open = (things: Things) => {
  const home = testHome(engine, films, shield);
  for (const [kind, items] of Object.entries(things)) home.core.put(kind, items);
  return { home, maker: createMaker(home.core) };
};
const filled = () =>
  open(homes.docker!.app ? { ...homes.docker, app: appsOf(14), stat: statsOf('app-4', 'app-13') } : {});
const kindsOf = (board: Board) => board.widgets.map(({ kind }) => kind);

describe('Pages', () => {
  it.each(Object.keys(homes))('proposes only widgets with data for the home "%s"', (name) => {
    const things = homes[name]!;
    const { maker } = open(things);
    for (const { widgets } of maker.ready()) {
      expect(new Set(widgets.map(({ id }) => id)).size).toBe(widgets.length);
      for (const { kind, source } of widgets) {
        const { reads, of } = shelf[kind]!;
        if (reads) expect(things[reads]?.length, kind).toBeGreaterThan(0);
        if (of) expect(things[of]!.some(({ id }) => id === source)).toBe(true);
      }
    }
  });
  it.each([
    ['nothing', ['home']],
    ['docker', ['home']],
    ['nas', ['home', 'storage']],
    ['cluster', ['home', 'machines', 'storage']],
    ['guests', ['home', 'machines']],
    ['mixed', ['home', 'house', 'machines']],
  ])('offers the pages that fit the home "%s"', (name, pages) => {
    expect(
      open(homes[name]!)
        .maker.list()
        .map(({ id }) => id),
    ).toEqual(pages);
  });
  it('fills a page of a large home exactly and leaves a small home small', () => {
    const cells = (name: string) =>
      open(homes[name]!)
        .maker.make(null)[0]!
        .widgets.reduce((sum, { size }) => sum + { '1x1': 1, '2x1': 2, '2x2': 4 }[size], 0);
    for (const name of ['nas', 'cluster', 'mixed']) expect(cells(name) % 10, name).toBe(0);
    expect(cells('docker')).toBeLessThanOrEqual(20);
  });
  it('chooses the size from the amount', () => {
    const sizeOf = (name: string, kind: string) =>
      open(homes[name]!)
        .maker.make(null)[0]!
        .widgets.find((one) => one.kind === kind)?.size;
    expect(sizeOf('docker', 'apps')).toBe('2x1');
    expect(sizeOf('nas', 'apps')).toBe('2x2');
  });
  it('shows only apps that say something, the busiest first', () => {
    const { maker } = filled();
    const { first, more } = maker.make(['home'])[0]!.wishes!;
    const apps = [...first, ...more].filter(({ kind }) => kind === 'app');
    expect(apps.map(({ source }) => source)).toEqual(['app-13', 'app-4']);
  });
  it('does not count on a plugin that waits for its key', async () => {
    const { home, maker } = filled();
    expect(kindsOf(maker.make(null)[0]!)).not.toContain('streams');
    await home.core.plugins.connect({ plugin: 'films', fields: {}, app: 'app-3', from: 'user' });
    expect(kindsOf(maker.make(null)[0]!)).toContain('streams');
  });
  it('gives the demo every page that has items, once', () => {
    const { home, maker } = open(homes.guests!);
    Object.assign(home.core.config, { demo: 'home' });
    const add = createPageAdder(home.core, maker);
    add();
    expect([...home.boards.keys()]).toEqual(['home', 'machines']);
    for (const kind of ['release', 'request', 'missing', 'download']) home.core.put(kind, [named('r')]);
    home.core.put('stream', [{ id: 's', name: 's', state: 'playing' }]);
    add();
    expect([...home.boards.keys()]).toEqual(['home', 'media', 'machines']);
    home.boards.delete('machines');
    add();
    expect([...home.boards.keys()]).toEqual(['home', 'media']);
    home.core.put('stream', []);
    expect(maker.make(['media'])[0]!.widgets.map(({ kind }) => kind)).toContain('streams');
  });
  it('renews automatic pages and leaves changed pages alone', async () => {
    const { home, maker } = open(homes.nas!);
    const [auto] = maker.make(null);
    home.core.boards.put({ ...auto!, name: 'My home' });
    home.core.boards.put({ id: 'machines', name: 'Machines', widgets: [{ id: 'x', kind: 'cpu', size: '1x1' }] });
    expect(refreshPages(home.core, maker)).toBe(0);
    await home.core.plugins.connect({ plugin: 'shield', fields: {}, from: 'user' });
    home.core.put('adblock', [named('shield')]);
    expect(refreshPages(home.core, maker, true)).toBe(0);
    expect(refreshPages(home.core, maker)).toBe(1);
    const page = home.boards.get('home')!;
    expect(page.name).toBe('My home');
    expect(page.widgets.some(({ kind }) => kind === 'dns')).toBe(true);
    expect(home.boards.get('machines')!.widgets).toHaveLength(1);
    expect(refreshPages(home.core, maker)).toBe(0);
  });
});
