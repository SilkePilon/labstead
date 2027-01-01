import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createBuilder } from '@labstead/kit/build';
import { type TryOptions, tryPlugin } from '@labstead/kit/try';

const run = promisify(execFile);

export interface Server {
  url: string;
  ssh?: string;
  username: string;
  password?: string;
  token?: string;
  key?: string;
}
export const cache = join(process.env.LAB_CACHE ?? join(homedir(), '.cache', 'labstead'), 'gits');

export const serverOf = async (name: string): Promise<Server | undefined> => {
  try {
    const found = (JSON.parse(await readFile(join(cache, 'servers.json'), 'utf8')) as Record<string, Server>)[name];
    if (!found) return undefined;
    await fetch(found.url, { signal: AbortSignal.timeout(2000), redirect: 'manual' });
    return found;
  } catch {
    return undefined;
  }
};

const builder = createBuilder();
const built = new Map<string, ReturnType<typeof builder.build>>();
export const openPlugin = async (id: string, fields: Record<string, string>, more: Partial<TryOptions> = {}) => {
  let plugin = built.get(id);
  if (!plugin) built.set(id, (plugin = builder.build(fileURLToPath(new URL(`../../${id}`, import.meta.url)))));
  return tryPlugin({ built: await plugin, fields, keep: new Map(), ...more });
};
export const closeBuilder = () => builder.close();

export interface PushOptions {
  branch?: string;
  message?: string;
  author?: string;
  ssh?: string;
}
export const pushTo = async (
  remote: string,
  files: Record<string, string | null>,
  { branch = 'main', message = 'Change by somebody else', author = 'Sam', ssh }: PushOptions = {},
): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), 'labstead-seed-'));
  const env = {
    PATH: process.env.PATH,
    HOME: folder,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    ...(ssh ? { GIT_SSH_COMMAND: ssh } : {}),
  };
  const git = async (...args: string[]) =>
    (await run('git', args, { cwd: folder, env, timeout: 50_000, maxBuffer: 2 ** 26 })).stdout.trim();
  try {
    await git('init', '--quiet', '--initial-branch', branch);
    await git('remote', 'add', 'origin', remote);
    const known = await git('ls-remote', 'origin', `refs/heads/${branch}`);
    if (known) {
      await git('fetch', '--quiet', '--depth=1', 'origin', branch);
      await git('reset', '--quiet', '--hard', 'FETCH_HEAD');
    }
    for (const [path, text] of Object.entries(files)) {
      const place = join(folder, path);
      if (text === null) await rm(place);
      else {
        await mkdir(dirname(place), { recursive: true });
        await writeFile(place, text);
      }
    }
    await git('add', '--all');
    await git('-c', `user.name=${author}`, '-c', 'user.email=sam@example.com', 'commit', '--quiet', '-m', message);
    await git('push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`);
    return await git('rev-parse', 'HEAD');
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
};
