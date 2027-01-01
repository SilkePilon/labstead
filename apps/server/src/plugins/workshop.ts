import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PluginEntry } from '@labstead/protocol';
import type { Boxes } from '@labstead/sandbox';
import { messageOf, Problem } from '../problem.ts';
import type { Bundle } from './bundles.ts';

interface Made extends Bundle {
  files: string[];
}
interface Builder {
  build(path: string, options: { from: PluginEntry['from'] }): Promise<Made>;
}
interface Needs {
  builtFolder: string;
  boxes(): Boxes;
}

const plainName = (error: unknown) => messageOf(error).replace(/\.new-[\w.-]*?(\.ya?ml)/g, 'plugin$1');
const unbuilt = () =>
  new Problem(
    422,
    'unbuilt',
    'This plugin has code and has to be built first. Run "pnpm plugin build" and add the JSON file',
  );

export const createWorkshop = ({ builtFolder, boxes }: Needs) => {
  let builder: Promise<Builder> | undefined;
  const open = () =>
    (builder ??= import('@labstead/kit/build').then(
      ({ createBuilder }) => createBuilder({ boxes: boxes() }) as Builder,
    ));

  const build = async (path: string, from: PluginEntry['from']): Promise<Made> => {
    const tool = await open().catch(() => {
      builder = undefined;
      throw unbuilt();
    });
    try {
      return await tool.build(path, { from });
    } catch (error) {
      throw new Problem(422, 'build', plainName(error));
    }
  };
  return {
    build,
    async fromFolder(path: string): Promise<{ code: string; readme?: string; logo?: string }> {
      const { code, readme, logo } = await build(path, 'own');
      return { code, ...(readme ? { readme } : {}), ...(logo ? { logo } : {}) };
    },
    async fromText(path: string): Promise<{ code: string }> {
      const runner = await readFile(join(builtFolder, '_file.json'), 'utf8').catch(() => undefined);
      if (runner === undefined) return { code: (await build(path, 'own')).code };
      const { fromText } = await import('@labstead/kit/ready');
      try {
        return fromText(await readFile(path, 'utf8'), JSON.parse(runner) as { code: string });
      } catch (error) {
        throw new Problem(422, 'plugin', plainName(error));
      }
    },
  };
};
export type Workshop = ReturnType<typeof createWorkshop>;
