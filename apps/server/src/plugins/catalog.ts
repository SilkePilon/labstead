import { existsSync, type FSWatcher, watch } from 'node:fs';
import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { PluginEntry } from '@labstead/protocol';
import type { Core } from '../core.ts';
import { messageOf, Problem } from '../problem.ts';
import { readShelf, type Shelved, shelveMemory } from './bundles.ts';
import type { OwnPlugins, Upload } from './own.ts';
import type { Workshop } from './workshop.ts';

const SETTLE_MS = 150;
const skipped = /^[._]|^node_modules$/;

interface Needs {
  core: Core;
  folder: string;
  ownFolder: string;
  live: boolean;
  workshop: Workshop;
  own: OwnPlugins;
  changed(id: string, problem?: string): void;
}

export const createCatalog = ({ core, folder, ownFolder, live, workshop, own, changed }: Needs) => {
  const log = core.log('plugins');
  const shelf = new Map<string, Shelved>();
  const places = new Map<string, string>();
  const watchers: FSWatcher[] = [];
  const waiting = new Map<string, NodeJS.Timeout>();

  const put = (path: string, one: Shelved): boolean => {
    const { id } = one.entry;
    const other = shelf.get(id);
    if (other && places.get(id) !== path && other.entry.from !== 'own' && one.entry.from === 'own') {
      log.warn('An own plugin has the id of a built-in plugin and is left out', { plugin: id });
      return false;
    }
    const fresh = other?.hash !== one.hash;
    shelf.set(id, one);
    places.set(id, path);
    return fresh;
  };
  const idAt = (path: string) => [...places].find(([, place]) => place === path)?.[0];

  const loadFolder = async (path: string) => {
    const built = shelveMemory(await workshop.build(path, 'labstead'));
    return put(path, built) ? built.entry.id : undefined;
  };
  const loadOwn = async (path: string) => {
    const bundle = shelveMemory(await own.read(path));
    return put(path, bundle) ? bundle.entry.id : undefined;
  };
  const attempt = async (path: string, load: (path: string) => Promise<string | undefined>, tell: boolean) => {
    try {
      const id = await load(path);
      if (id !== undefined && tell) changed(id);
    } catch (error) {
      const known = idAt(path);
      log.error('A plugin could not be loaded', { path, error: messageOf(error) });
      if (known !== undefined) changed(known, messageOf(error));
    }
  };

  const follow = (root: string, load: (path: string) => Promise<string | undefined>) => {
    if (!existsSync(root)) return;
    const changedFile = (_event: string, name: string | null) => {
      const first = name?.split(/[\\/]/)[0];
      if (!first || skipped.test(first) || /[\\/](node_modules|test|\.)/.test(name)) return;
      const path = join(root, first);
      clearTimeout(waiting.get(path));
      waiting.set(
        path,
        setTimeout(() => {
          waiting.delete(path);
          if (existsSync(path)) void attempt(path, load, true);
        }, SETTLE_MS).unref(),
      );
    };
    const unseen = (error: unknown) =>
      log.warn('Changes of plugins are no longer seen', { root, error: messageOf(error) });
    let watcher: FSWatcher;
    try {
      watcher = watch(root, { recursive: true }, changedFile);
    } catch (error) {
      unseen(error);
      return;
    }
    watcher.unref();
    watcher.on('error', unseen);
    watchers.push(watcher);
  };

  return {
    async load(): Promise<void> {
      if (live) {
        const names = existsSync(folder) ? await readdir(folder, { withFileTypes: true }) : [];
        const folders = names
          .filter((entry) => entry.isDirectory() && !skipped.test(entry.name))
          .map(({ name }) => join(folder, name))
          .filter((path) =>
            ['plugin.ts', 'plugin.js', 'plugin.yaml', 'plugin.yml'].some((file) => existsSync(join(path, file))),
          );
        await Promise.all(folders.map((path) => attempt(path, loadFolder, false)));
        follow(folder, loadFolder);
      } else for (const one of await readShelf(folder)) put(folder, one);
      await mkdir(ownFolder, { recursive: true, mode: 0o700 });
      for (const path of await own.list()) await attempt(path, loadOwn, false);
      follow(ownFolder, loadOwn);
    },
    get: (id: string) => shelf.get(id),
    all: (): PluginEntry[] =>
      [...shelf.values()].map(({ entry }) => entry).sort((a, b) => a.name.localeCompare(b.name)),
    shelved: () => shelf.values(),
    async add(source: string | Upload, { mayReplace }: { mayReplace(id: string): boolean }): Promise<Shelved> {
      const bundle = await own.add(source, (id) => {
        const known = shelf.get(id)?.entry;
        if (!known) return;
        if (known.from !== 'own')
          throw new Problem(
            409,
            'builtin',
            `There is already a built-in plugin with the id ${id}. Use another id in the file`,
          );
        if (!mayReplace(id))
          throw new Problem(
            409,
            'exists',
            `The plugin ${known.name} already uses the id ${id}. Replace it or use another id`,
          );
      });
      const { id } = bundle.manifest;
      const one = shelveMemory(bundle);
      shelf.set(id, one);
      const path = (await own.list()).find((place) => new RegExp(`[\\\\/]${id}(\\.(json|ya?ml))?$`).test(place));
      places.set(id, path ?? ownFolder);
      return one;
    },
    async remove(id: string): Promise<void> {
      shelf.delete(id);
      places.delete(id);
      await own.remove(id);
    },
    close() {
      for (const watcher of watchers) watcher.close();
      for (const timer of waiting.values()) clearTimeout(timer);
    },
  };
};
export type Catalog = ReturnType<typeof createCatalog>;
