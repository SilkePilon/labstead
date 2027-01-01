import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { forgejo, wanted } from './lab.ts';
import { type Managed, MIB, openManaged } from './managed.ts';

describe.skipIf(!wanted)('a pull request that is merged on the git host', () => {
  let here: Managed;
  beforeAll(async () => {
    here = await openManaged('elsewhere');
  }, 180_000);
  afterAll(() => here?.close(), 60_000);

  it('is noticed and followed until the app runs', async () => {
    const { owner, id, server, finished, inGit } = here;
    await owner.call('settings.save', { save: 'pull' });
    const { result } = await finished(await owner.call('apps.apply', { id, change: { memory: 80 * MIB } }));
    const { change, pull } = result as { change: string; pull: { id: string } };
    await forgejo('POST', `/repos/alex/homelab/pulls/${pull.id}/merge`, { Do: 'squash' });
    await vi.waitUntil(() => server.core.changes.get(change)?.state === 'done', { timeout: 180_000, interval: 300 });
    expect(await inGit()).toContain('memory: 80Mi');
  }, 240_000);
});
