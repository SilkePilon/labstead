import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { wanted } from './lab.ts';
import { type Managed, openManaged } from './managed.ts';

describe.skipIf(!wanted)('an app that Argo CD manages, changed with a pull request', () => {
  let here: Managed;
  beforeAll(async () => {
    here = await openManaged('pull');
  }, 180_000);
  afterAll(() => here?.close(), 60_000);

  it('merges several settings and rolls them back', async () => {
    const { owner, id, manifest, finished, inGit } = here;
    await owner.call('settings.save', { save: 'pull' });
    const { setup } = await owner.call('apps.setup', { id });
    const variables = setup.variables!.map((one) => (one.name === 'WHOAMI_NAME' ? { ...one, value: 'two' } : one));
    const { result } = await finished(await owner.call('apps.apply', { id, change: { replicas: 2, variables } }));
    expect(result).toMatchObject({ state: 'open' });
    const { pending } = await owner.call('apps.setup', { id });
    expect(pending).toMatchObject({ state: 'open', pull: { link: expect.stringContaining('/pulls/') } });
    await finished(await owner.call('apps.merge', { id, change: pending!.id }));
    const now = await inGit();
    expect(now).toContain('replicas: 2');
    expect(now).toContain('value: two # shown on the page');
    await owner.call('settings.save', { save: 'commit' });
    const list = await owner.call('apps.changes', { id, days: 30 });
    expect(list.map(({ what, to }) => [what, to])).toEqual([
      ['Settings', 'Replicas, WHOAMI_NAME'],
      ['Installation', expect.any(String)],
    ]);
    await finished(await owner.call('apps.undo', { id, change: list[0]!.id }));
    expect(await inGit()).toBe(manifest);
  }, 240_000);
});
