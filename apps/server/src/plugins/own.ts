import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, extname, isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import type { Boxes } from '@labstead/sandbox';
import type { Plugin } from '@labstead/sdk';
import { toEntry } from '@labstead/sdk/manifest';
import { Problem } from '../problem.ts';
import type { Bundle } from './bundles.ts';
import type { Workshop } from './workshop.ts';

const LARGEST = 5 * 2 ** 20;
const DOWNLOAD_MS = 20_000;
const fileNames = ['plugin.json', 'plugin.yaml', 'plugin.yml'];
const idRule = /^[a-z][a-z0-9-]{1,40}$/;
const run = promisify(execFile);

const isText = (path: string) => /\.ya?ml$/.test(path);
const refuse = (message: string) => new Problem(422, 'plugin', message);

async function fetchText(url: string): Promise<string | undefined> {
  const answer = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_MS) }).catch(() => undefined);
  if (!answer?.ok || !answer.body) return undefined;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of answer.body) {
    size += chunk.byteLength;
    if (size > LARGEST) throw refuse('The plugin is larger than 5 MB');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return /^\s*<(!doctype|html)/i.test(text) ? undefined : text;
}

const rawAddresses = (repo: URL, file: string) => {
  const base = repo.href.replace(/\.git$/, '').replace(/\/$/, '');
  return [
    `${base}/raw/HEAD/${file}`,
    `${base}/-/raw/HEAD/${file}`,
    `${base}/raw/branch/main/${file}`,
    `${base}/raw/branch/master/${file}`,
  ];
};

export interface Upload {
  name: string;
  text: string;
}
type Check = (id: string) => void;

export const createOwnPlugins = ({
  folder,
  boxes,
  workshop,
}: {
  folder: string;
  boxes(): Boxes;
  workshop: Workshop;
}) => {
  async function declare(name: string, code: string): Promise<Plugin> {
    const box = await boxes()
      .open({ plugin: name, code })
      .catch((error: unknown) => {
        throw refuse(`The plugin does not start: ${error instanceof Error ? error.message : error}`);
      });
    const declared = box.manifest as unknown as Plugin;
    box.close();
    return declared;
  }

  async function check(
    bundle: { code: string; map?: string; readme?: string; logo?: string },
    name: string,
  ): Promise<Bundle> {
    const plugin = await declare(name, bundle.code);
    if (typeof plugin.id !== 'string' || !idRule.test(plugin.id))
      throw refuse('The id of a plugin needs 2 to 41 lowercase letters, numbers and dashes');
    let manifest: Bundle['manifest'];
    try {
      manifest = toEntry(plugin, { from: 'own', version: '0.0.0' });
    } catch (error) {
      throw refuse(`The plugin is not complete: ${error instanceof Error ? error.message : error}`);
    }
    return { ...bundle, manifest, plugin, hash: createHash('sha256').update(bundle.code).digest('hex') };
  }

  async function read(path: string): Promise<Bundle> {
    const name = basename(path, extname(path));
    const info = await stat(path);
    if (info.isFile()) {
      if (info.size > LARGEST) throw refuse('The plugin is larger than 5 MB');
      if (isText(path)) return check(await workshop.fromText(path), name);
      const built = JSON.parse(await readFile(path, 'utf8')) as Partial<Bundle>;
      if (typeof built.code !== 'string') throw refuse(`${basename(path)} is not a built plugin`);
      const { code, readme, logo } = built;
      return check({ code, ...(readme ? { readme } : {}), ...(logo ? { logo } : {}) }, name);
    }
    const names = await readdir(path);
    const ready = fileNames.find((file) => names.includes(file));
    return ready ? read(join(path, ready)) : check(await workshop.fromFolder(path), name);
  }

  async function keep(from: string, source: string, allow: Check, text?: string): Promise<Bundle> {
    const draft = join(folder, `.new-${process.pid}-${Date.now()}${extname(from)}`);
    await mkdir(folder, { recursive: true, mode: 0o700 });
    try {
      if (text === undefined)
        await cp(from, draft, {
          recursive: true,
          filter: async (path) => !/[\\/](node_modules|\.git)$/.test(path) && !(await lstat(path)).isSymbolicLink(),
        });
      else await writeFile(draft, text, { mode: 0o600 });
      const bundle = await read(draft);
      const { id } = bundle.manifest;
      allow(id);
      const isFolder = (await stat(draft)).isDirectory();
      for (const old of ['', '.json', '.yaml', '.yml'])
        await rm(join(folder, id + old), { recursive: true, force: true });
      await rename(draft, join(folder, isFolder ? id : id + (isText(from) ? '.yaml' : '.json')));
      return bundle;
    } catch (error) {
      if (error instanceof SyntaxError) throw refuse(`${source} is not a plugin`);
      throw error;
    } finally {
      await rm(draft, { recursive: true, force: true });
    }
  }

  async function clone(source: string, allow: Check): Promise<Bundle | undefined> {
    const at = join(folder, `.git-${process.pid}-${Date.now()}`);
    await mkdir(folder, { recursive: true, mode: 0o700 });
    try {
      await run('git', ['clone', '--quiet', '--depth', '1', '--', source, at], {
        timeout: 60_000,
        env: { PATH: process.env.PATH, HOME: folder, GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: 'https:http:ssh' },
      });
      return await keep(at, source, allow);
    } catch (error) {
      if (error instanceof Problem) throw error;
      return undefined;
    } finally {
      await rm(at, { recursive: true, force: true });
    }
  }

  return {
    async list(): Promise<string[]> {
      if (!existsSync(folder)) return [];
      const entries = await readdir(folder, { withFileTypes: true });
      return entries
        .filter(({ name }) => !/^[._]/.test(name))
        .filter((entry) => entry.isDirectory() || /\.(json|ya?ml)$/.test(entry.name))
        .map(({ name }) => join(folder, name));
    },
    read,
    async add(source: string | Upload, allow: Check): Promise<Bundle> {
      if (typeof source !== 'string') {
        if (!/\.(json|ya?ml)$/i.test(source.name))
          throw refuse('Select a YAML file, or the JSON file of a built plugin');
        return keep(basename(source.name).toLowerCase(), source.name, allow, source.text);
      }
      const text = source.trim();
      if (isAbsolute(text)) {
        if (!existsSync(text)) throw refuse(`There is nothing at ${text}`);
        return keep(text, text, allow);
      }
      if (/^(ssh:\/\/|git@[\w.-]+:)[\w./~-]+$/.test(text)) {
        const cloned = await clone(text, allow);
        if (cloned) return cloned;
        throw refuse('This address cannot be read from here. Use the https address of the repository');
      }
      const url = URL.canParse(text) ? new URL(text) : undefined;
      if (!url || !/^https?:$/.test(url.protocol))
        throw refuse('Enter a folder, or an address that starts with https://');
      if (/\.(json|ya?ml)$/.test(url.pathname)) {
        const found = await fetchText(url.href);
        if (found === undefined) throw refuse('There is no plugin at this address');
        return keep(url.pathname, text, allow, found);
      }
      for (const file of fileNames)
        for (const address of rawAddresses(url, file)) {
          const found = await fetchText(address);
          if (found !== undefined) return keep(file, text, allow, found);
        }
      const cloned = await clone(url.href, allow);
      if (cloned) return cloned;
      throw refuse('This repository has no plugin.json or plugin.yaml in its main folder');
    },
    async remove(id: string): Promise<void> {
      for (const end of ['', '.json', '.yaml', '.yml'])
        await rm(join(folder, id + end), { recursive: true, force: true });
    },
  };
};
export type OwnPlugins = ReturnType<typeof createOwnPlugins>;
