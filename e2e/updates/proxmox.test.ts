import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readLab, whyIdle } from './lab.ts';
import { UpdatesSite } from './site.ts';

const idle = await whyIdle('proxmox');

describe.skipIf(idle)(`updates of Proxmox VE${idle && `. ${idle}`}`, () => {
  const site = new UpdatesSite({ plugins: ['proxmox'] });
  beforeAll(async () => {
    await site.open();
    const { url, tokens } = readLab().proxmox!;
    const { id, secret } = tokens.admin;
    await site.connect('proxmox', { address: url, token: `${id}=${secret}` });
  });
  afterAll(() => site.close());

  it('shows the plan and the checks of a node, and waits for a person', async () => {
    const offer = await site.until(
      'update of the node',
      () =>
        (site.view.list('items:update') as { id: string; name: string }[]).find(({ name }) =>
          name.startsWith('Proxmox VE on'),
        ),
      120_000,
    );
    const waiting = await site.offer(offer.id);
    expect(waiting).toMatchObject({ type: 'packages', target: { kind: 'machine' }, undo: false });
    expect(waiting.state).toMatch(/review|ready|blocked/);
    expect(waiting.packages!.length).toBeGreaterThan(0);
    expect(waiting.checks.map(({ name }) => name)).toContain('Rollback');
    expect(waiting.affects.length).toBeGreaterThan(0);
    await site.install({ ids: [offer.id], when: Date.now() + 3_600_000 });
    await site.until('planned update', () => site.waiting(offer.id)?.state === 'scheduled');
    await site.owner.call('updates.cancel', { id: offer.id });
    await site.until('update without a plan', () => site.waiting(offer.id)?.state !== 'scheduled');
    expect(await site.past(offer.id)).toEqual([]);
  });
});
