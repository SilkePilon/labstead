import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import type { Core } from '../../src/core.ts';
import { createCatalog } from '../../src/plugins/catalog.ts';

vi.mock('node:fs', async (original) => ({
  ...(await original<typeof import('node:fs')>()),
  watch: () => {
    throw Object.assign(new Error('EMFILE: too many open files, watch'), { code: 'EMFILE' });
  },
}));

test('starts when the machine has no room to watch more folders', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'labstead-watching-'));
  const warn = vi.fn();
  const catalog = createCatalog({
    core: { log: () => ({ debug() {}, info() {}, warn, error() {} }) } as unknown as Core,
    folder,
    ownFolder: folder,
    live: true,
    workshop: {} as never,
    own: { list: async () => [] } as never,
    changed() {},
  });
  await catalog.load();
  expect(warn).toHaveBeenCalledWith('Changes of plugins are no longer seen', {
    root: folder,
    error: expect.stringContaining('EMFILE'),
  });
  catalog.close();
  await rm(folder, { recursive: true });
});
