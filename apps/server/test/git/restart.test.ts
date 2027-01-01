import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { MIB, world } from './world.ts';

const folder = mkdtempSync(join(tmpdir(), 'labstead-changes-'));
const repo = 'https://git.example.com/alex/homelab.git';
const apps = { memos: { path: 'apps/memos/app.yaml', repo } };
afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe('after a restart of the site', () => {
  it('goes on with a pull request and finishes a rollout', async () => {
    const database = join(folder, 'a.db');
    const first = world(apps, { database });
    first.setting('pull');
    const task = await first.finish(await first.call('apps.apply', { id: 'memos', change: { memory: 256 * MIB } }));
    const { change } = task.result as { change: string };
    first.stop();
    first.core.db.close();

    const second = world(apps, { database });
    expect((await second.call('apps.setup', { id: 'memos' })).pending).toMatchObject({ id: change, state: 'open' });
    second.core.db.run("UPDATE git_changes SET state = 'syncing'");
    const row = second.core.db.get<{ data: string }>('SELECT data FROM git_changes')!;
    const data = {
      ...JSON.parse(second.core.secrets.open(row.data)),
      state: 'syncing',
      commit: second.git.head,
      syncedFrom: { memos: 'old' },
    };
    second.core.db.run('UPDATE git_changes SET data = ?', second.core.secrets.seal(JSON.stringify(data)));
    second.stop();
    second.core.db.close();

    const third = world(apps, { database });
    await expect.poll(() => third.core.changes.get(change)?.state).toBe('done');
    third.stop();
  });
  it('closes a change that was cut off before anything was written', async () => {
    const database = join(folder, 'b.db');
    const first = world(apps, { database });
    first.core.answer('git.commit', () => new Promise(() => {}));
    void first.call('apps.apply', { id: 'memos', change: { memory: 256 * MIB } });
    await expect.poll(() => first.core.changes.list({ open: true }).length).toBe(1);
    first.stop();
    first.core.db.close();
    const second = world(apps, { database });
    expect(second.core.changes.list()).toMatchObject([
      { state: 'failed', fault: 'The site stopped during this change' },
    ]);
    second.stop();
  });
});
