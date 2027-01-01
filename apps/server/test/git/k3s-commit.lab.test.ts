import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { wanted } from './lab.ts';
import { type Managed, MIB, openManaged } from './managed.ts';

describe.skipIf(!wanted)('an app that Argo CD manages, changed with a commit', () => {
  let here: Managed;
  beforeAll(async () => {
    here = await openManaged('commit');
  }, 180_000);
  afterAll(() => here?.close(), 60_000);

  it('commits, syncs and rolls out', async () => {
    const { owner, id, path, manifest, appNow, finished, inGit } = here;
    const view = await owner.call('apps.setup', { id });
    expect(view).toMatchObject({ way: 'commit', setup: { memory: 64 * MIB }, file: { path } });
    const plan = await owner.call('apps.plan', { id, change: { memory: 96 * MIB } });
    expect(plan.files).toMatchObject([{ path, after: manifest.replace('64Mi', '96Mi') }]);
    await finished(await owner.call('apps.apply', { id, change: { memory: 96 * MIB } }));
    expect(await inGit()).toBe(manifest.replace('64Mi', '96Mi'));
    await vi.waitUntil(() => appNow()?.memoryLimit === 96 * MIB, { timeout: 30_000 });
    expect(appNow()).toMatchObject({ state: 'running' });
  }, 180_000);
});
