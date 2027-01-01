import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const KEEP_MS = 30 * 86_400_000;
const short = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 32);

export interface Seen {
  at: number;
  branch: string;
  heads: Map<string, string>;
}
export interface Copy {
  folder: string;
  lock<T>(work: () => Promise<T>): Promise<T>;
  way?: string;
  seen?: Seen | undefined;
  fetches?: number;
}

export class Store {
  readonly #folder: string;
  readonly #copies = new Map<string, Copy>();
  #cleaned = false;

  constructor(folder: string) {
    this.#folder = folder;
  }

  async copy(link: string, repo: string): Promise<Copy> {
    if (!this.#cleaned) {
      this.#cleaned = true;
      await this.#clean().catch(() => {});
    }
    const key = `${link}\0${repo}`;
    let copy = this.#copies.get(key);
    if (!copy) {
      let last: Promise<unknown> = Promise.resolve();
      copy = {
        folder: join(this.#folder, short(link), `${short(repo)}.git`),
        lock(work) {
          const mine = last.then(work, work);
          last = mine.catch(() => {});
          return mine;
        },
      };
      this.#copies.set(key, copy);
    }
    await this.#prepare(copy.folder);
    return copy;
  }

  async scratch(copy: Copy): Promise<{ path: string; remove(): Promise<void> }> {
    const path = await mkdtemp(join(copy.folder, 'index-'));
    return { path: join(path, 'index'), remove: () => rm(path, { recursive: true, force: true }) };
  }

  async drop(link: string): Promise<void> {
    for (const key of this.#copies.keys()) if (key.startsWith(`${link}\0`)) this.#copies.delete(key);
    await rm(join(this.#folder, short(link)), { recursive: true, force: true });
  }

  async reset(copy: Copy): Promise<void> {
    await rm(copy.folder, { recursive: true, force: true });
    await this.#prepare(copy.folder);
  }

  async edges(copy: Copy): Promise<Set<string>> {
    const text = await readFile(join(copy.folder, 'shallow'), 'utf8').catch(() => '');
    return new Set(text.split('\n').filter(Boolean));
  }

  async #prepare(folder: string): Promise<void> {
    if (existsSync(join(folder, 'HEAD'))) {
      await utimes(folder, new Date(), new Date()).catch(() => {});
      return;
    }
    await mkdir(join(folder, 'objects'), { recursive: true, mode: 0o700 });
    await mkdir(join(folder, 'refs', 'heads'), { recursive: true, mode: 0o700 });
    await writeFile(join(folder, 'config'), '[core]\n\trepositoryformatversion = 0\n\tbare = true\n', { mode: 0o600 });
    await writeFile(join(folder, 'HEAD'), 'ref: refs/heads/main\n', { mode: 0o600 });
  }

  async #clean(): Promise<void> {
    const late = Date.now() - KEEP_MS;
    for (const link of await readdir(this.#folder)) {
      const names = await readdir(join(this.#folder, link));
      for (const name of names) {
        const path = join(this.#folder, link, name);
        if ((await stat(path)).mtimeMs < late) await rm(path, { recursive: true, force: true });
      }
    }
  }
}
