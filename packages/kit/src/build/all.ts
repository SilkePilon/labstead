import { createHash } from 'node:crypto';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { bundleRunner } from './bundle.ts';
import { type BuildOptions, type Built, createBuilder } from './index.ts';
import { findSource } from './source.ts';

export interface BuildResult {
  name: string;
  built?: Built;
  error?: unknown;
}

export async function listPlugins(root: string): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true });
  const folders = entries.filter((entry) => entry.isDirectory() && !/^[._]|^node_modules$/.test(entry.name));
  const known = await Promise.all(
    folders.map(({ name }) =>
      findSource(join(root, name)).then(
        () => name,
        () => '',
      ),
    ),
  );
  return known.filter((name) => name !== '').sort();
}

async function writeRunner(path: string): Promise<void> {
  const { code, map } = await bundleRunner();
  await writeFile(path, JSON.stringify({ code, map, hash: createHash('sha256').update(code).digest('hex') }));
}

export async function buildAll(
  root: string,
  out: string,
  options: BuildOptions & { only?: string[] } = {},
): Promise<BuildResult[]> {
  const { only = [], ...how } = options;
  const names = only.length > 0 ? only : await listPlugins(root);
  const builder = createBuilder();
  if (only.length === 0) await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  try {
    await writeRunner(join(out, '_file.json'));
    return await Promise.all(
      names.map(async (name): Promise<BuildResult> => {
        try {
          const { files: _files, ...built } = await builder.build(join(root, name), how);
          await writeFile(join(out, `${built.manifest.id}.json`), JSON.stringify(built));
          return { name, built };
        } catch (error) {
          return { name, error };
        }
      }),
    );
  } finally {
    await builder.close();
  }
}
