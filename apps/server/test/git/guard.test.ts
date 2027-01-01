import { describe, expect, it } from 'vitest';
import { createCallbacks } from '../../src/plugins/callbacks.ts';
import { fakeCore } from '../fake-core.ts';

const core = fakeCore(':memory:', {
  repos: { find: async () => null, tree: async () => [], read: async (address) => `from ${address}` },
});
core.put('gitops', [{ id: 'memos', repo: 'https://git.example.com/alex/homelab' }]);
const callbacks = createCallbacks(core, {} as never);
const as = (plugin: object, provides: string[] = []) =>
  callbacks.of({ shelved: { plugin: { name: 'Test', ...plugin }, entry: { provides } } } as never, undefined).git;
const read = (git: ReturnType<typeof as>, address: string) =>
  Promise.resolve().then(() => git.read(address, 'a.yaml', undefined, new AbortController().signal));

describe('which plugins may read which repositories', () => {
  const clone = 'git@git.example.com:alex/homelab.git';
  it('lets plugins read that change, install or sync apps', async () => {
    for (const git of [as({ setup: {} }), as({ installer: {} }), as({}, ['gitops'])])
      expect(await read(git, clone)).toBe(`from ${clone}`);
  });
  it('refuses every other plugin', async () => {
    await expect(read(as({}, ['app']), clone)).rejects.toMatchObject({ code: 'denied' });
  });
  it('refuses repositories that belong to no app', async () => {
    for (const address of ['https://git.example.com/alex/diary', 'https://other.example.com/alex/homelab'])
      await expect(read(as({ setup: {} }), address)).rejects.toMatchObject({ code: 'denied' });
  });
});
