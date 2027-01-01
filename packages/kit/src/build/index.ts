import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { type Boxes, createBoxes } from '@labstead/sandbox';
import type { Plugin } from '@labstead/sdk';
import { type PluginEntry, toEntry } from '@labstead/sdk/manifest';
import { readDeclaration } from '../ready/declaration.ts';
import { fromText } from '../ready/fill.ts';
import { type Bundle, bundle, bundleRunner } from './bundle.ts';
import { findSource } from './source.ts';

export interface Built {
  manifest: PluginEntry;
  plugin: Plugin;
  code: string;
  map: string;
  logo?: string;
  readme?: string;
  hash: string;
}
export interface BuiltFolder extends Built {
  files: string[];
}
export interface BuildOptions {
  from?: PluginEntry['from'];
  version?: string;
}
export interface Builder {
  build(path: string, options?: BuildOptions): Promise<BuiltFolder>;
  close(): Promise<void>;
}

const ownVersion = async () => {
  const text = await readFile(new URL('../../package.json', import.meta.url), 'utf8');
  return (JSON.parse(text) as { version: string }).version;
};

export function createBuilder(shared: { boxes?: Boxes } = {}): Builder {
  let own: Boxes | undefined;
  const boxes = () =>
    shared.boxes ??
    (own ??= createBoxes({
      onHostCall: async () => {
        throw new Error('A plugin cannot use lab while it is built');
      },
      onLog: () => {},
    }));
  let runner: Promise<Bundle> | undefined;
  const fillRunner = async (path: string): Promise<Bundle> => {
    const { map } = await (runner ??= bundleRunner());
    const { code } = fromText(await readFile(path, 'utf8'), await runner, basename(path));
    return { code, map, files: [] };
  };
  return {
    async build(path, { from = 'labstead', version } = {}) {
      const source = await findSource(path);
      const bundling = source.type === 'file' ? fillRunner(source.main) : bundle(source, from === 'labstead');
      const { code, map, files } = await bundling;
      const plugin = await readDeclaration(boxes(), source.name, code, map);
      const manifest = toEntry(plugin, { from, version: version ?? (await ownVersion()) });
      const hash = createHash('sha256')
        .update(code)
        .update(source.readme ?? '')
        .update(source.logo ?? '')
        .digest('hex');
      return {
        manifest,
        plugin,
        code,
        map,
        ...(source.logo === undefined ? {} : { logo: source.logo }),
        ...(source.readme === undefined ? {} : { readme: source.readme }),
        hash,
        files: [...new Set([...source.files, ...files])],
      };
    },
    async close() {
      await own?.close();
      own = undefined;
    },
  };
}
