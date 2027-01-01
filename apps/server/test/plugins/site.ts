import { mkdtempSync, rmSync } from 'node:fs';
import { BlockList } from 'node:net';
import { tmpdir } from 'node:os';
import { join, join as joinPath } from 'node:path';
import type { CallInput, CallName, CallOutput, Connection, Me } from '@labstead/protocol';
import { type Item, permissions, type Rule } from '@labstead/sdk';
import { vi } from 'vitest';
import type { Config } from '../../src/config.ts';
import type { Core, FileSection, Handlers, Who } from '../../src/core.ts';
import { createItems } from '../../src/items/index.ts';
import { createPlugins, type PluginOptions } from '../../src/plugins/index.ts';
import { createTasks } from '../../src/tasks/index.ts';
import { type FakeCore, fakeCore } from '../fake-core.ts';

export const SHELF = joinPath(import.meta.dirname, 'shelf');

export const person = (name: string, rule: Rule = 'allow', more: Partial<Me> = {}): Me => ({
  ...{ id: name.toLowerCase(), name, kind: 'user', level: 'owner', apps: null },
  can: Object.fromEntries(permissions.map((permission) => [permission, rule])) as Me['can'],
  ...more,
});
export const alex = person('Alex');
export const whoIs = (me: Me): Who => ({ me, site: 'home' });

export interface Site {
  core: FakeCore;
  data: string;
  viewers: { count: number };
  sections: Map<string, FileSection>;
  shapes: Map<string, (who: Who, entry: unknown) => unknown>;
  call<N extends CallName>(name: N, input: CallInput<N>, me?: Me): Promise<CallOutput<N>>;
  until<T>(read: () => T | undefined | false | null, ms?: number): Promise<T>;
  ids(kind: string): string[];
  one(kind: string, id: string): (Item & Record<string, unknown>) | undefined;
  connection(id: string): Connection | undefined;
  stop(): Promise<void>;
}

export const openSite = async (options: PluginOptions & { data?: string } = {}): Promise<Site> => {
  const { data = mkdtempSync(join(tmpdir(), 'labstead-plugins-')), ...rest } = options;
  const viewers = { count: 1 };
  const core = fakeCore(join(data, 'site.db'));
  core.config = {
    data,
    url: 'https://lab.example.com',
    demo: false,
    offline: false,
    proxies: new BlockList(),
  } as unknown as Config;
  Object.assign(core.access, {
    rule: (me: Me, permission: keyof Me['can'], app?: string) =>
      me.apps && app && !me.apps.includes(app) ? 'block' : (me.can[permission] ?? 'allow'),
    sees: (me: Me, item: Item) =>
      me.apps === null || me.apps === undefined || me.apps.includes(item.kind === 'app' ? item.id : (item.app ?? '')),
  });
  const audit: unknown[] = [];
  Object.assign(core, { audit: { add: (entry: unknown) => audit.push(entry), read: () => audit } });
  Object.assign(core.live, { page() {}, size: () => viewers.count });
  const sections = new Map<string, FileSection>();
  Object.assign(core.settings, { section: (section: FileSection) => sections.set(section.key, section) });
  const shapes: Site['shapes'] = new Map();
  Object.assign(core.live, { shape: (topic: string, view: never) => shapes.set(topic, view) });
  const items = createItems(core);
  core.items = items;
  const plugins = createPlugins(core, { folder: SHELF, live: true, ...rest });
  core.plugins = plugins;
  const tasks = createTasks(core);
  core.tasks = tasks;
  await plugins.module.start?.(core);
  await tasks.module.start?.(core);

  const site: Site = {
    ...{ core, data, viewers, sections, shapes },
    call: async (name, input, me = alex) =>
      (core.handlers as Required<Handlers>)[name](input as never, whoIs(me), new AbortController().signal) as never,
    until: (read, ms = 5000) => vi.waitUntil(read as () => never, { timeout: ms, interval: 10 }) as never,
    ids: (kind) =>
      core.items
        .all(kind)
        .map(({ id }) => id)
        .sort(),
    one: (kind, id) => core.items.one(kind, id) as never,
    connection: (id) => core.plugins.connection(id),
    async stop() {
      await tasks.module.stop?.(core);
      await plugins.module.stop?.(core);
      await items.module.stop?.(core);
      core.db.close();
    },
  };
  return site;
};
export const removeSite = (site: { data: string }) => rmSync(site.data, { recursive: true, force: true });
export const auditOf = ({ core }: { core: Core }) => core.audit.read({ limit: 100 });
