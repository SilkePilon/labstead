import type { Connection, PluginState } from '@labstead/protocol';
import { adblock, definePlugin, gitops, type Plugin, part, platform, release, route, stream } from '@labstead/sdk';
import { type PluginEntry, toEntry } from '@labstead/sdk/manifest';
import type { Core } from '../../src/core.ts';
import { findsOf, type Rules } from '../../src/discovery/apps/rules.ts';
import type { Around } from '../../src/discovery/around.ts';
import { type FakeCore, fakeCore } from '../fake-core.ts';

const key = { address: { type: 'address', label: 'Address' }, token: { type: 'secret', label: 'API key' } } as const;
const about = { about: '', what: '', group: 'Other' as const };
const test = async () => {};

export const engine = definePlugin({
  ...about,
  id: 'engine',
  name: 'Engine',
  group: 'Cluster',
  finds: { sockets: ['/var/run/engine.sock', '$XDG_RUNTIME_DIR/engine.sock'] },
  platform: {
    order: 1,
    help: {
      missing: {
        text: 'The socket is not mounted',
        steps: [{ text: 'Add this to volumes', copy: '- {socket}:{socket}' }],
      },
      denied: {
        text: 'Group {group} may use the socket',
        steps: [{ text: 'Add the group', copy: 'group_add: ["{group}"]' }],
      },
    },
  },
  connect: {
    via: 'docker',
    optional: true,
    fields: { address: { type: 'address', label: 'Address', optional: true } },
    test,
  },
  provides: { platform, part },
});
export const films = definePlugin({
  ...about,
  id: 'films',
  name: 'Films',
  group: 'Media',
  finds: {
    images: ['films/server', 'lscr.io/linuxserver/films'],
    charts: ['films'],
    port: 8096,
    probe: { path: '/info', contains: '"product":"films"' },
    unlock: [{ field: 'token', env: 'FILMS_KEY' }],
  },
  connect: { fields: key, test },
  provides: { stream, release },
  pages: [
    { name: 'Cinema', icon: 'film', first: 'streams coming', large: 'apps+', more: 'cpu memory updates restarts' },
  ],
});
export const shield = definePlugin({
  ...about,
  id: 'shield',
  name: 'Shield',
  group: 'Network',
  finds: { images: ['shield'], port: 80 },
  connect: { fields: { address: key.address }, test },
  provides: { adblock },
});
export const sync = definePlugin({
  ...about,
  id: 'sync',
  name: 'Sync',
  needs: 'engine',
  finds: { images: ['sync/sync'] },
  provides: { gitops },
});
export const door = definePlugin({
  ...about,
  id: 'door',
  name: 'Door',
  group: 'Network',
  finds: { images: ['door'] },
  provides: { route },
});

export const rulesOf = (...plugins: unknown[]): Rules[] =>
  (plugins as Plugin[]).map((plugin) => ({
    plugin,
    entry: toEntry(plugin, { from: 'labstead', version: '1.0.0' }) as PluginEntry,
    finds: findsOf(plugin),
  }));
export const around = (more: Partial<Around> = {}): Around => ({
  ...{
    container: true,
    cluster: false,
    hasCluster: false,
    name: 'abcdef123456',
    ids: [],
    user: 1000,
    groups: [1000],
    mapped: false,
    guarded: false,
  },
  ...{ gateway: '172.18.0.1', domains: [], nets: [{ address: '172.18.0.9', cidr: '172.18.0.9/16', mac: '' }] },
  ...more,
});

export interface TestHome {
  core: FakeCore;
  connections: Connection[];
  on: Set<string>;
  settings: Record<string, Record<string, unknown>>;
  boards: Map<string, ReturnType<Core['boards']['all']>[number]>;
}
export function testHome(...plugins: unknown[]): TestHome {
  const rules = new Map(rulesOf(...plugins).map((one) => [one.entry.id, one]));
  const home: TestHome = { core: undefined as never, connections: [], on: new Set(), settings: {}, boards: new Map() };
  const connect = async ({
    id,
    plugin,
    name,
    fields,
    app,
    from,
  }: Parameters<Core['plugins']['connect']>[0]): Promise<Connection> => {
    const made: Connection = {
      ...{
        id: id ?? `${plugin}-${home.connections.length + 1}`,
        plugin,
        name: name ?? plugin,
        state: 'connected',
        fields,
        filled: [],
      },
      ...{ from, since: 1, checked: 1, ...(app ? { app } : {}) },
    };
    home.connections = [...home.connections.filter((one) => one.id !== made.id), made];
    home.on.add(plugin);
    home.core.bus.emit('connection', { connection: made });
    return made;
  };
  home.core = fakeCore(':memory:', {
    boards: {
      all: () => [...home.boards.values()],
      sort(ids: string[]) {
        const pages = [...home.boards].sort(([a], [b]) => ids.indexOf(a) - ids.indexOf(b));
        home.boards.clear();
        for (const [id, page] of pages) home.boards.set(id, page);
      },
      put: (board: never) => void home.boards.set((board as { id: string }).id, board),
      maker() {},
    } as never,
    audit: { add() {}, read: () => [] },
  });
  Object.assign(home.core.plugins, {
    connect,
    catalog: () => [...rules.values()].map(({ entry }) => entry),
    loaded: (id: string) => rules.get(id),
    connections: () => home.connections,
    connection: (id: string) => home.connections.find((one) => one.id === id),
    states: () => [...rules.keys()].map((id) => home.core.plugins.state(id)!),
    state: (id: string) =>
      rules.has(id)
        ? ({ id, on: home.on.has(id), settings: home.settings[id] ?? {} } as unknown as PluginState)
        : undefined,
    async turn(id: string, on: boolean) {
      if (on === home.on.has(id)) return;
      if (on) home.on.add(id);
      else home.on.delete(id);
      home.core.bus.emit('plugin', { state: home.core.plugins.state(id)! });
    },
  });
  Object.assign(home.core.items, {
    find: (kind: string, { address = '' }: { address?: string }) =>
      home.core.items.all(kind).find((item) => {
        const { addresses = [], hosts = [] } = item as unknown as { addresses?: string[]; hosts?: string[] };
        const place = address.replace(/^\w+:\/\//, '').split('/')[0]!;
        return addresses.includes(place) || hosts.includes(place.split(':')[0]!);
      }),
  });
  return home;
}
