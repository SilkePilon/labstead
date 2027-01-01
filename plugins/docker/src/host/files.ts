import { toBytes } from '../engine/bytes.ts';
import { explain, isMissing, said, statusOf } from '../engine/errors.ts';
import { type Entry, readTar, writeTar } from '../engine/tar.ts';
import type { AnyLab, HostConfig } from '../engine/types.ts';
import { createHelper, removeContainer } from './helper.ts';
import { anyImage } from './images.ts';

export interface Stat {
  name: string;
  size: number;
  mode: number;
  mtime: string;
  linkTarget: string;
}

const LINKS = 8;
const FOLDER = 2 ** 31;
const LINK = 2 ** 27;
export const isFolder = ({ mode }: Stat) => mode >= FOLDER;
export const isLink = ({ mode }: Stat) => Math.floor(mode / LINK) % 2 === 1;

export const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/')) || '/';
export const homeOf = (folder: string) => /^(\/home\/[^/]+|\/root|\/Users\/[^/]+)(\/|$)/.exec(folder)?.[1];
export const lastOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

export function resolvePath(base: string, path: string): string {
  const parts: string[] = [];
  for (const part of (path.startsWith('/') ? path : `${base}/${path}`).split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '' && part !== '.') parts.push(part);
  }
  return `/${parts.join('/')}`;
}

export class Archive {
  readonly #lab: AnyLab;
  readonly #id: string;

  constructor(lab: AnyLab, id: string) {
    this.#lab = lab;
    this.#id = id;
  }

  get #path() {
    return `/containers/${this.#id}/archive`;
  }

  async stat(path: string): Promise<Stat | undefined> {
    const answer = await this.#lab.fetch(this.#path, { method: 'HEAD', query: { path } });
    if (answer.status === 404) return undefined;
    if (!answer.ok) throw new Error(`${path} cannot be read (${answer.status})`);
    const bytes = Uint8Array.from(atob(answer.headers['x-docker-container-path-stat'] ?? ''), (letter) =>
      letter.charCodeAt(0),
    );
    return JSON.parse(new TextDecoder().decode(bytes)) as Stat;
  }

  async entry(path: string): Promise<{ entry: Entry; path: string } | undefined> {
    let at = path;
    for (let hops = 0; hops < LINKS; hops++) {
      const stat = await this.stat(at);
      if (!stat) return undefined;
      if (isFolder(stat)) throw new Error(`${path} is a folder`);
      const answer = await this.#lab.fetch(this.#path, { query: { path: at }, timeout: '2m' });
      if (answer.status === 404) return undefined;
      if (!answer.ok) throw explain(new Error(await answer.text()), path);
      const [entry] = readTar(await answer.bytes());
      if (!entry) return undefined;
      if (entry.type !== 'link') return { entry, path: at };
      at = resolvePath(parentOf(at), entry.link);
    }
    throw new Error(`${path} is a link that leads in circles`);
  }

  async read(path: string): Promise<Uint8Array | undefined> {
    return (await this.entry(path))?.entry.data;
  }

  async list(folder: string, known: Set<string>): Promise<string[]> {
    const answer = await this.#lab.fetch(this.#path, { query: { path: folder }, timeout: '2m' });
    if (!answer.ok) return [];
    const parent = parentOf(folder);
    return readTar(await answer.bytes())
      .filter(({ type }) => type !== 'folder')
      .map(({ name }) => `${parent === '/' ? '' : parent}/${name}`)
      .filter((path) => !known.has(path));
  }

  async write(path: string, data: string | Uint8Array, owner: Partial<Entry> = {}): Promise<void> {
    const known = await this.entry(path);
    const at = known?.path ?? path;
    const { mode, uid, gid } = known?.entry ?? owner;
    const body = writeTar([
      { name: lastOf(at), data: toBytes(data), mode: mode ?? 0o644, uid: uid ?? 0, gid: gid ?? 0 },
    ]);
    await this.put(parentOf(at), body, path);
  }

  async put(folder: string, tar: Uint8Array, path = folder): Promise<void> {
    try {
      await this.#lab.put(this.#path, undefined, {
        query: { path: folder, copyUIDGID: true },
        body: tar,
        headers: { 'content-type': 'application/x-tar' },
        timeout: '2m',
      });
    } catch (error) {
      if (statusOf(error) === 403 || /read-only/i.test(said(error)))
        throw new Error(`${path} is read only`, { cause: error });
      if (isMissing(error)) throw new Error(`The folder ${folder} does not exist`, { cause: error });
      throw explain(error, path);
    }
  }
}

export interface Bound {
  from: string;
  to?: string;
  write?: boolean;
}

export class MissingFolder extends Error {
  readonly folder: string;
  constructor(folder: string) {
    super(`The folder ${folder} does not exist on the machine`);
    this.folder = folder;
  }
}

export function missingFolder(error: unknown): Error {
  const missing = /bind source path does not exist: (\S+)|(?:stat|lstat|statfs) (\S+): no such file/i.exec(said(error));
  return missing ? new MissingFolder(missing[1] ?? missing[2]!) : explain(error, 'Files of the machine');
}

const bindOf = ({ from, to = from, write = false }: Bound) => ({
  Type: 'bind',
  Source: from,
  Target: to,
  ReadOnly: !write,
});
export const bindMounts = (bounds: Bound[]): NonNullable<HostConfig['Mounts']> => bounds.map(bindOf);

export async function withFolders<T>(lab: AnyLab, bounds: Bound[], run: (archive: Archive) => Promise<T>): Promise<T> {
  const image = await anyImage(lab);
  return withImage(lab, image, { Mounts: bindMounts(bounds) }, run);
}

export async function withImage<T>(
  lab: AnyLab,
  image: string,
  host: HostConfig,
  run: (archive: Archive) => Promise<T>,
): Promise<T> {
  let id: string;
  try {
    id = await createHelper(lab, {
      use: 'files',
      image,
      entrypoint: ['true'],
      cmd: [],
      minutes: 15,
      host: { NetworkMode: 'none', UsernsMode: 'host', ...host },
    });
  } catch (error) {
    throw missingFolder(error);
  }
  try {
    return await run(new Archive(lab, id));
  } finally {
    if (!lab.signal.aborted) await removeContainer(lab, id);
  }
}
