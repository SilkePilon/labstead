import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkPlugin } from '@labstead/sdk/check';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createBuilder } from '../src/build/index.ts';
import { checkFolder } from '../src/check/folder.ts';
import { createPlugin } from '../src/new/index.ts';
import { fixture, openPlugin } from '../src/test/index.ts';

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'labstead-new-'));
});
afterAll(() => rm(folder, { recursive: true }));

test.each(['code', 'file'] as const)('a new plugin with %s works and passes the rules', async (type) => {
  const id = `heat-pump-${type}`;
  await createPlugin({ id, name: 'Heat pump', into: folder, type });
  const path = join(folder, id);
  const builder = createBuilder();
  const built = await builder.build(path, { from: 'own' });
  await builder.close();
  expect(built.manifest).toMatchObject({
    id,
    name: 'Heat pump',
    provides: ['app'],
    actions: [{ id: 'restart', name: 'Restart', permission: 'restart' }],
  });
  expect([...checkPlugin(built.plugin), ...(await checkFolder(built, path))]).toEqual([]);

  const answers = await fixture(new URL('../src/new/templates/code/test/fixtures/status.json', import.meta.url));
  await using plugin = await openPlugin(path, { answers });
  expect((await plugin.collect()).app).toMatchObject([
    { id, name: 'Heat pump', state: 'running', version: '1.4.0', since: 1_798_790_400_000 },
  ]);
  plugin.answer('GET /api/status', {
    version: '1.4.1',
    healthy: true,
    ...(type === 'code' ? { startedAt: '2027-01-02T08:00:00Z' } : {}),
  });
  const [now] = (await plugin.collect()).app!;
  expect(now.version).toBe('1.4.1');
  if (type === 'file') expect(now.since).toBeUndefined();
  await plugin.act('restart', id);
  expect(plugin.changes).toMatchObject([{ method: 'POST', path: '/api/restart' }]);
});

test('refuses a wrong id and an existing folder', async () => {
  await expect(createPlugin({ id: 'Heat Pump', into: folder, type: 'code' })).rejects.toThrow('is not an id');
  await expect(createPlugin({ id: 'heat-pump-code', into: folder, type: 'code' })).rejects.toThrow('already exists');
});
