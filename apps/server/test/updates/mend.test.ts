import type { UpdateFile } from '@labstead/protocol';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { HOUR } from '../../src/updates/clock.ts';
import type { Mend } from '../../src/updates/index.ts';
import { createHome, type Home } from './home.ts';
import { createWorld, type World } from './world.ts';

let world: World;
let home: Home;
beforeEach(() => {
  world = createWorld();
  world.image('docker.io/jellyfin/jellyfin', {
    '10.12.3': { at: '2026-12-01T00:00:00Z' },
    '10.12.4': { at: '2026-12-29T00:00:00Z' },
  });
});
afterEach(() => void home?.updates.stop?.(home.core));

const open = async (mend: Mend) => {
  home = await createHome({
    world,
    mend,
    seed: (one) => one.app('jellyfin', 'jellyfin/jellyfin:10.12.3'),
  });
  const { settings } = home.core;
  const first = settings.get();
  settings.get = () => ({ ...first, assistant: { ...first.assistant, on: true } });
};
const ended = async () => {
  for (const task of home.core.tasks.list()) await home.core.tasks.wait(task.id);
};

test('a fix waits for a person, also when a rule had planned the update', async () => {
  let given: UpdateFile[] = [];
  await open(async ({ files, prompt, step }) => {
    given = files;
    expect(prompt).toContain('Update Jellyfin from 10.12.3 to 10.12.4.');
    step('Changing compose.yaml…');
    return { files: files.map((file) => ({ ...file, after: `${file.after}\nfixed: true` })), note: 'Not tested.' };
  });
  expect(home.one('jellyfin')).toMatchObject({ state: 'scheduled' });
  await home.call('updates.mend', { id: 'jellyfin' });
  await ended();
  expect(given).toHaveLength(1);
  expect(home.one('jellyfin')).toMatchObject({
    state: 'review',
    plannedAt: null,
    verdict: 'Fix ready for review',
    fix: { state: 'ready', note: 'Not tested.' },
    files: [{ after: expect.stringContaining('fixed: true') }],
  });
  for (let i = 0; i < 4; i++) await home.round(12 * HOUR);
  expect(home.records).toHaveLength(0);

  await home.call('updates.install', { ids: ['jellyfin'], when: 'now' });
  await ended();
  await home.round(HOUR);
  expect(home.records[0]!.files[0]!.after).toContain('fixed: true');
});
test('a failed fix says why', async () => {
  await open(async () => {
    throw new Error('Nothing was changed. The database has to be converted first.');
  });
  await home.call('updates.mend', { id: 'jellyfin' });
  await ended();
  expect(home.one('jellyfin')!.fix).toMatchObject({
    state: 'failed',
    step: expect.stringContaining('converted first'),
  });
});
