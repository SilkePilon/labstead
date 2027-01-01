import type { Imported } from '@labstead/sdk';
import { describe, expect, it } from 'vitest';
import type { Who } from '../../src/core.ts';
import { createApply } from '../../src/discovery/imports/apply.ts';
import { makePlan, previewOf } from '../../src/discovery/imports/plan.ts';
import { findPlugin } from '../../src/discovery/imports/products.ts';
import { films, rulesOf, shield, testHome } from './home.ts';

const who = { me: { id: 'alex', name: 'Alex', kind: 'user' }, site: '' } as unknown as Who;
const nothing = { links: [], checks: [], reached: () => undefined };
const imported: Imported = {
  links: [
    { name: 'Cinema', address: 'https://films.home.example', container: 'films', logo: 'films' },
    { name: 'Router', address: 'http://192.0.2.1' },
    { name: 'Empty', address: '' },
  ],
  connections: [
    { plugin: 'Films', fields: { address: 'http://films:8096', key: 'abc' } },
    { plugin: 'shield', fields: {} },
    { plugin: 'unheard-of', fields: { address: 'http://x' } },
  ],
  checks: [
    { name: 'Cinema', target: 'http://films:8096/health', type: 'http' },
    { name: 'Blog', target: 'https://blog.example.com', type: 'http', every: 120, paused: true },
    { name: 'Gateway', target: '192.0.2.1', type: 'ping' },
  ],
  pages: [{ name: 'Living room', items: ['Router', 'Cinema', 'Empty'] }],
  rules: [{ container: 'films', how: 'auto' }],
};
const home = () => {
  const made = testHome(films, shield, { ...films, id: 'links', name: 'Links', finds: undefined, connect: undefined });
  made.core.put('app', [{ id: 'films', name: 'films', state: 'running', addresses: ['films:8096'] }]);
  made.core.put('part', [{ id: 'films', name: 'films', app: 'films', image: 'films/server' }]);
  return made;
};

describe('Plan of an import', () => {
  it('matches what is already here and lists what is left out', () => {
    const plan = makePlan(home().core, imported, { ...nothing, reached: () => 'http://192.0.2.11:18096' });
    const preview = previewOf(plan, new Map(plan.connections.map((one) => [one, { ok: true }])));
    expect(preview.apps).toEqual([
      { name: 'Cinema', app: 'films', logo: 'films', address: 'https://films.home.example' },
    ]);
    expect(preview.links).toEqual([{ name: 'Router', address: 'http://192.0.2.1' }]);
    expect(preview.connections).toEqual([
      { plugin: 'films', name: 'Films', state: 'ready' },
      { plugin: 'shield', name: 'Shield', state: 'refused', fault: 'The key is missing' },
      { plugin: 'unheard-of', name: 'unheard-of', state: 'missing' },
    ]);
    expect(plan.connections[0]!.fields).toEqual({ address: 'http://192.0.2.11:18096', token: 'abc' });
    expect(preview.checks).toEqual([{ name: 'Blog', target: 'https://blog.example.com', every: 120 }]);
    expect(preview.rules).toEqual([{ app: 'films', how: 'auto' }]);
    expect(preview.skipped).toEqual(['Empty, because it has no address', 'Gateway: ping checks']);
  });
  it('finds a plugin under the names other tools use', () => {
    const catalog = rulesOf(
      { ...films, id: 'adguard-home', name: 'AdGuard Home' },
      { ...films, id: 'seerr', name: 'Seerr' },
    ).map(({ entry }) => entry);
    expect(findPlugin(catalog, 'adGuardHome')?.id).toBe('adguard-home');
    expect(findPlugin(catalog, 'adguard')?.id).toBe('adguard-home');
    expect(findPlugin(catalog, 'overseerr')?.id).toBe('seerr');
    expect(findPlugin(catalog, 'plex')).toBeUndefined();
  });
});

describe('Applying an import', () => {
  const run = async () => {
    const made = home();
    const names: unknown[] = [];
    const saved: { name: string; target: string; every?: number }[] = [];
    const paused: string[] = [];
    Object.assign(made.core.items, { rename: (_kind: string, id: string, change: object) => names.push([id, change]) });
    made.core.api.call = (async (
      name: string,
      input: { settings: { list: { address: string; name: string; app?: string }[] } },
    ) => {
      if (name === 'updates.tracked') return [];
      made.settings.links = input.settings;
      made.core.put(
        'app',
        input.settings.list
          .filter(({ app }) => !app)
          .map((row) => ({ id: row.name.toLowerCase(), name: row.name, link: row.address, state: 'running' })),
      );
    }) as never;
    const checks = {
      list: () => saved,
      save: (check: { name: string; target: string; every?: number }) => ({ id: `own-${saved.push(check)}` }),
      pause: (id: string) => void paused.push(id),
    };
    const apply = createApply({ core: made.core, checks });
    const once = async () => {
      const known = {
        ...nothing,
        links: (made.settings.links?.list ?? []) as { address: string }[],
        checks: saved.map(({ target }) => target),
      };
      const plan = makePlan(made.core, imported, known);
      return apply(
        { id: 'homepage', name: 'Homepage' },
        plan,
        plan.connections.filter(({ state }) => state === 'open'),
        who,
      );
    };
    return { made, names, saved, paused, once };
  };
  it('brings over names, connections, links, checks and pages', async () => {
    const { made, names, saved, paused, once } = await run();
    const { done, failed } = await once();
    expect(failed).toEqual([]);
    expect(done).toEqual(['1 name', '1 connection', '2 links', '1 check', '1 page']);
    expect(names).toEqual([['films', { name: 'Cinema', logo: 'films' }]]);
    expect(saved).toEqual([{ name: 'Blog', target: 'https://blog.example.com', every: 120_000 }]);
    expect(paused).toEqual(['own-1']);
    expect(made.connections).toEqual([expect.objectContaining({ plugin: 'films', from: 'import', app: 'films' })]);
    expect(made.boards.get('homepage-1')?.widgets.map(({ source }) => source)).toEqual(['router', 'films']);
  });
  it('adds nothing twice', async () => {
    const { made, saved, once } = await run();
    await once();
    await once();
    expect(made.connections).toHaveLength(1);
    expect(saved).toHaveLength(1);
    expect(made.boards.size).toBe(1);
    expect(made.settings.links?.list).toHaveLength(2);
  });
});
