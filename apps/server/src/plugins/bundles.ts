import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PluginEntry } from '@labstead/protocol';
import type { Plugin } from '@labstead/sdk';

export interface Bundle {
  manifest: PluginEntry;
  plugin: Plugin;
  code: string;
  map?: string;
  logo?: string;
  readme?: string;
  hash: string;
}
export interface Shelved {
  entry: PluginEntry;
  plugin: Plugin;
  hash: string;
  read(): Promise<Pick<Bundle, 'code' | 'map' | 'readme'>>;
}

const entryOf = ({ manifest, logo }: Bundle): PluginEntry =>
  manifest.logo === undefined && logo !== undefined ? { ...manifest, logo } : manifest;

export const shelveMemory = (bundle: Bundle): Shelved => ({
  entry: entryOf(bundle),
  plugin: bundle.plugin,
  hash: bundle.hash,
  read: async () => bundle,
});

export const readBundle = async (path: string): Promise<Bundle> => {
  const bundle = JSON.parse(await readFile(path, 'utf8')) as Partial<Bundle>;
  if (!bundle.manifest?.id || !bundle.plugin || typeof bundle.code !== 'string')
    throw new Error(`${path} is not a built plugin`);
  return { hash: createHash('sha256').update(bundle.code).digest('hex'), ...bundle } as Bundle;
};

export const shelveFile = async (path: string): Promise<Shelved> => {
  const bundle = await readBundle(path);
  return {
    entry: entryOf(bundle),
    plugin: bundle.plugin,
    hash: bundle.hash,
    async read() {
      const { code, readme } = await readBundle(path);
      return { code, readme };
    },
  };
};

export const readShelf = async (folder: string): Promise<Shelved[]> => {
  if (!existsSync(folder)) return [];
  const names = (await readdir(folder)).filter(
    (name) => /^[^_.].*\.json$/.test(name) && name !== 'package.json' && !name.startsWith('tsconfig'),
  );
  return Promise.all(names.map((name) => shelveFile(join(folder, name))));
};

export const createActiveShelf = (folder: string) => {
  const pathOf = (id: string) => join(folder, `${id}.json`);
  return {
    async load(): Promise<Map<string, Shelved>> {
      const found = await readShelf(folder).catch(() => []);
      return new Map(found.map((one) => [one.entry.id, one]));
    },
    async save({ entry, plugin, hash, read }: Shelved): Promise<Shelved> {
      await mkdir(folder, { recursive: true, mode: 0o700 });
      const path = pathOf(entry.id);
      const { code, readme } = await read();
      await writeFile(`${path}.new`, JSON.stringify({ manifest: entry, plugin, hash, code, readme }), { mode: 0o600 });
      await rename(`${path}.new`, path);
      return shelveFile(path);
    },
    drop: (id: string) => rm(pathOf(id), { force: true }),
  };
};
export type ActiveShelf = ReturnType<typeof createActiveShelf>;
