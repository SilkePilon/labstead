import { type Forge, keys } from './forge.ts';
import type { World } from './list.ts';
import { openPlugin, pushTo } from './seed.ts';

interface Options {
  plugin: string;
  repo: string;
  empty: string;
  fields(url: string, key: string): Record<string, string>;
  addresses(url: string): string[];
  unknown(url: string): string;
  author?: string;
}
export const forgeWorld =
  (forge: Forge, { plugin, repo, empty, fields, addresses, unknown, author }: Options) =>
  async (): Promise<World> => {
    const url = await forge.start();
    await Promise.all([forge.create(repo), forge.create(empty)]);
    await pushTo(forge.folder(repo), { 'README.md': '# Home\n' }, { message: 'First' });
    const open = (key: string) => openPlugin(plugin, fields(url, key));
    const stages = await Promise.all([open(keys.writer), open(keys.reader), open('not-a-key-0123456789')]);
    const [stage, reader, wrong] = stages;
    return {
      ...{ stage, reader, wrong, repo, empty },
      ...(author ? { author } : {}),
      addresses: addresses(url),
      unknown: unknown(url),
      push: (files, options) => pushTo(forge.folder(repo), files, options),
      protect: (branch) => forge.protect(repo, branch),
      async close() {
        await Promise.all(stages.map((one) => one.close()));
        await forge.stop();
      },
    };
  };
