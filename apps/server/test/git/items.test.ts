import type { change } from '@labstead/sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { createItems } from '../../src/items/index.ts';
import { manifest, world } from './world.ts';

const repo = 'https://git.example.com/alex/homelab.git';
let here: ReturnType<typeof world> | undefined;
afterEach(() => here?.stop());

describe('changes as items', () => {
  it('joins a commit of the git plugin with what the site knows about it', async () => {
    here = world({ memos: { path: 'apps/memos/app.yaml', repo }, whoami: { path: 'apps/whoami/app.yaml', repo } });
    const { core, git } = here;
    const before = { all: core.items.all, one: core.items.one };
    Object.assign(core.plugins, {
      connection: (id: string) => ({ id, plugin: 'git', state: 'connected', filled: [], fields: {} }),
    });
    const items = createItems(core);
    for (const kind of ['app', 'gitops'])
      items.apply({
        plugin: 'kube',
        connection: 'kube-1',
        collector: kind,
        details: false,
        items: { [kind]: JSON.parse(JSON.stringify(before.all(kind))) },
      });
    Object.assign(core, { items });
    const at = Date.now() - 60_000;
    const update = git.push(
      'chore: update memos',
      { 'apps/memos/app.yaml': manifest('memos', { version: '1.1.0' }) },
      { time: at },
    );
    const both = git.push(
      'Both',
      {
        'apps/memos/app.yaml': manifest('memos', { version: '1.1.0', memory: 1 }),
        'apps/whoami/app.yaml': manifest('whoami', { memory: 1 }),
      },
      { time: at + 1 },
    );
    items.apply({
      plugin: 'git',
      connection: 'git-1',
      collector: 'all',
      details: false,
      items: {
        repo: [{ id: 'alex/homelab', name: 'alex/homelab', link: 'https://git.example.com/alex/homelab' }],
        change: [update, both].map((commit) => ({
          id: `alex/homelab@${commit}`,
          name: commit === both ? 'Both' : 'chore: update memos',
          at,
          author: 'renovate[bot]',
          repo: 'alex/homelab',
          commit,
        })),
      },
    });
    items.flush();
    const changes = () => items.all<typeof change>('change');
    await expect
      .poll(() => changes().find((one) => one.commit === update), { timeout: 8000 })
      .toMatchObject({
        app: items.all('app').find(({ name }) => name === 'Memos')!.id,
        type: 'update',
        before: '1.0.0',
        after: '1.1.0',
        author: 'renovate[bot]',
      });
    expect(changes()).toHaveLength(2);
    expect(changes().find((one) => one.commit === both)).toMatchObject({ type: 'settings', name: 'Both' });
    expect(changes().find((one) => one.commit === both)!.app).toBeUndefined();
  }, 15_000);
});
