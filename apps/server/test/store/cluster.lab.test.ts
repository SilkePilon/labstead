import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import type { Task } from '@labstead/protocol';
import type { app } from '@labstead/sdk';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createStore } from '../../src/store/index.ts';
import { forgejo, lab, partsWith, wanted } from '../git/lab.ts';
import { startTest, type TestServer, type Visitor } from '../kit/server.ts';

const run = promisify(execFile);
const MINUTE = 60_000;
const names = (process.env.STORE_APPS ?? 'linkding,miniflux').split(',');

describe.skipIf(!wanted)('apps of the store on a cluster that is managed in git', () => {
  let server: TestServer;
  let owner: Visitor;
  let target = '';
  const made: string[] = [];
  const kubectl = async (...args: string[]) =>
    (await run('kubectl', ['--kubeconfig', lab.k3s.kubeconfig, ...args], { timeout: MINUTE })).stdout.trim();
  const finished = async ({ id }: Task) => {
    const done = await server.core.tasks.wait(id);
    expect(done.fault).toBeUndefined();
    return done.result as { app?: string; state?: string; link?: string };
  };

  beforeAll(async () => {
    const parts = await partsWith('kubernetes', 'argocd', 'forgejo');
    server = await startTest({}, { parts, modules: [(core) => createStore(core)] });
    owner = await server.owner();
    await owner.call('settings.save', { save: 'commit' });
    await owner.call('connections.save', { plugin: 'forgejo', fields: { address: lab.git.url, token: lab.git.token } });
    await owner.call('connections.save', {
      plugin: 'kubernetes',
      fields: { kubeconfig: readFileSync(lab.k3s.kubeconfig, 'utf8') },
    });
    await owner.call('plugins.turn', { id: 'argocd', on: true });
    await vi.waitUntil(() => server.core.items.all('gitops').length > 3, { timeout: MINUTE, interval: 500 });
    target = server.core.plugins.providers('installer')[0]!.connection;
  }, 3 * MINUTE);
  afterAll(async () => {
    await server?.clean();
    if (!made.length) return;
    const { tree } = await forgejo('GET', '/repos/alex/homelab/git/trees/main?recursive=true&per_page=500');
    const files = (tree as { path: string; sha: string; type: string }[])
      .filter(
        ({ path, type }) =>
          type === 'blob' && made.some((id) => path.startsWith(`apps/${id}/`) || path === `bootstrap/${id}.yaml`),
      )
      .map(({ path, sha }) => ({ operation: 'delete', path, sha }));
    if (files.length)
      await forgejo('POST', '/repos/alex/homelab/contents', { branch: 'main', message: 'test: remove apps', files });
    for (const id of made) {
      await kubectl('delete', 'application', '-n', 'argocd', id, '--ignore-not-found', '--wait=false');
      await kubectl('delete', 'namespace', id, '--ignore-not-found', '--wait=false');
    }
  }, 2 * MINUTE);

  it.for(names.map((id, at) => ({ id, data: at > 0 })))('$id', { timeout: 15 * MINUTE }, async ({ id, data }) => {
    const { fields } = await owner.call('store.app', { id, target });
    const values = Object.fromEntries(fields.map((field) => [field.id, field.default ?? '']));
    const plan = await owner.call('store.plan', { id, target, values });
    expect(plan.files.filter(({ repo }) => repo).length).toBeGreaterThan(1);
    made.push(id);
    const { app: started } = await finished(await owner.call('store.install', { id, target, values }));
    const found = () => server.core.items.one<typeof app>('app', started!);
    await vi.waitUntil(() => found()?.state === 'running' && found()?.gitops, { timeout: 3 * MINUTE, interval: 1000 });
    const list = async (what: string) =>
      (await kubectl('get', what, '-n', id, '-o', 'name', '--ignore-not-found')).split('\n').filter(Boolean);
    const claims = await list('pvc');
    await finished(await owner.call('store.remove', { app: started!, data }));
    await vi.waitUntil(async () => !(await list('deploy')).length, { timeout: 3 * MINUTE, interval: 2000 });
    if (data) await vi.waitUntil(async () => !(await list('pvc')).length, { timeout: 2 * MINUTE, interval: 2000 });
    else expect(await list('pvc')).toEqual(claims);
    const left = await owner.call('store.plan', { id, target, values }).then(
      () => 'nothing',
      (error: Error) => error.message,
    );
    expect(left).toMatch(data ? /^nothing$/ : /already exists/);
  });
});
