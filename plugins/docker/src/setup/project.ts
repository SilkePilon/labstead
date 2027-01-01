import { compose } from '../apps/labels.ts';
import type { Unit } from '../apps/unit.ts';
import { toText } from '../engine/bytes.ts';
import type { AnyLab } from '../engine/types.ts';
import { dropBench, openBench } from '../host/bench.ts';
import { Archive, type Bound, homeOf, MissingFolder, parentOf, resolvePath, withFolders } from '../host/files.ts';
import { readDotenv } from './dotenv.ts';
import type { Values } from './interpolate.ts';
import { interpolate } from './interpolate.ts';

export type Plain = Record<string, any>;
export interface Source {
  path: string;
  text: string;
  value: Plain;
  base: string;
}
export interface EnvFile {
  path: string;
  text: string;
  shared: boolean;
}
export interface Project {
  name: string;
  folder: string;
  entries: string[];
  sources: Source[];
  envFiles: EnvFile[];
  bounds: Bound[];
  values: Values;
}

export class NoFiles extends Error {}

const listOf = <T>(value: T | T[] | undefined | null): T[] =>
  Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];

const covers = (folder: string, path: string) =>
  path === folder || path.startsWith(folder === '/' ? '/' : `${folder}/`);

export function translate(path: string, units: Unit[]): string[] {
  const found = units.flatMap(({ details }) =>
    (details?.Mounts ?? [])
      .filter(({ Destination, Source }) => Source && Destination !== '/' && covers(Destination, path))
      .map(({ Source, Destination }) => `${Source}${path.slice(Destination.length)}`),
  );
  return [...new Set([path, ...found])];
}

class Loader {
  readonly outside = new Set<string>();
  readonly #archive: Archive;
  readonly #bounds: Bound[];

  constructor(archive: Archive, bounds: Bound[]) {
    this.#archive = archive;
    this.#bounds = bounds;
  }

  async read(path: string): Promise<string | undefined> {
    const folder = parentOf(path);
    if (!this.#bounds.some(({ from, to = from }) => covers(to, folder))) {
      this.outside.add(folder);
      return undefined;
    }
    const data = await this.#archive.read(path);
    return data && toText(data);
  }
}

const parse = async (lab: AnyLab, path: string, text: string): Promise<Plain> => {
  try {
    const value = await lab.yaml.parse<Plain | null>(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch (error) {
    throw new Error(`${path}: ${error instanceof Error ? error.message : error}`, { cause: error });
  }
};

interface Include {
  path: string | string[];
  project_directory?: string;
  env_file?: string | string[];
}

type Start = Pick<Project, 'name' | 'folder' | 'entries'>;

async function load(lab: AnyLab, loader: Loader, start: Start, shared: string[]) {
  const { folder, entries } = start;
  const envFiles: EnvFile[] = [];
  const sources: Source[] = [];
  const home = homeOf(folder);
  const values: Values = { PWD: folder, ...(home ? { HOME: home } : {}), COMPOSE_PROJECT_NAME: start.name };
  for (const path of shared) {
    const text = await loader.read(path);
    if (text === undefined) continue;
    envFiles.push({ path, text, shared: true });
    for (const { name, value } of readDotenv(text)) values[name] = interpolate(value, values).text;
  }
  const open = async (path: string, base: string): Promise<Source | undefined> => {
    const known = sources.find((source) => source.path === path);
    if (known) return known;
    const text = await loader.read(path);
    if (text === undefined) return undefined;
    const source = { path, text, value: await parse(lab, path, text), base };
    sources.push(source);
    for (const one of listOf<string | Include>(source.value.include)) {
      const include: Include = typeof one === 'string' ? { path: one } : one;
      for (const each of listOf(include.path)) {
        const name = resolvePath(base, interpolate(each, values).text);
        await open(name, include.project_directory ? resolvePath(base, include.project_directory) : parentOf(name));
      }
      for (const each of listOf(include.env_file)) await openEnv(resolvePath(base, each), true);
    }
    for (const service of Object.values((source.value.services ?? {}) as Record<string, Plain | null>)) {
      const parent = service?.extends as { file?: string } | string | undefined;
      if (typeof parent === 'object' && parent?.file) {
        const name = resolvePath(base, interpolate(parent.file, values).text);
        await open(name, parentOf(name));
      }
      for (const file of envFilesOf(service, base, values)) await openEnv(file.path, false);
    }
    return source;
  };
  const openEnv = async (path: string, isShared: boolean) => {
    if (envFiles.some((file) => file.path === path)) return;
    const text = await loader.read(path);
    if (text !== undefined) envFiles.push({ path, text, shared: isShared });
  };
  const opened: (Source | undefined)[] = [];
  for (const path of entries) opened.push(await open(path, folder));
  return { sources, envFiles, values, missing: entries.filter((_path, index) => !opened[index]) };
}

export const envFilesOf = (service: Plain | null | undefined, base: string, values: Values) =>
  listOf<string | { path: string; required?: boolean }>(service?.env_file).map((file) => {
    const { path, required = true } = typeof file === 'string' ? { path: file } : file;
    return { path: resolvePath(base, interpolate(path, values).text), required };
  });

export const filesOf = (unit: Unit) => {
  const folder = unit.labels[compose.folder];
  const names = unit.labels[compose.files]?.split(',').filter(Boolean) ?? [];
  if (!folder || names.length === 0) return undefined;
  return { name: unit.place.project!, folder, entries: names.map((name) => resolvePath(folder, name)) };
};

const gone = (path: string) => new NoFiles(`${path} does not exist anymore`);

const places = new Map<string, string>();

async function findPlace(lab: AnyLab, folder: string, units: Unit[], file?: string): Promise<Bound | undefined> {
  for (const from of translate(folder, units)) {
    try {
      const works = await withFolders(
        lab,
        [{ from, to: folder }],
        async (archive) => file === undefined || (await archive.stat(file)) !== undefined,
      );
      if (!works) continue;
      places.set(folder, from);
      return { from, to: folder };
    } catch (error) {
      if (!(error instanceof MissingFolder)) throw error;
    }
  }
  return undefined;
}

interface Attempt {
  project: Omit<Project, 'bounds'>;
  missing: string[];
  outside: string[];
}

async function attempt(
  lab: AnyLab,
  bounds: Bound[],
  start: Start,
  envs: string[],
  shared: boolean,
): Promise<Attempt | undefined> {
  const read = async (archive: Archive) => {
    const loader = new Loader(archive, bounds);
    const { missing, ...loaded } = await load(lab, loader, start, envs);
    return { project: { ...start, ...loaded }, missing, outside: [...loader.outside] };
  };
  try {
    if (!shared) return await withFolders(lab, bounds, read);
    const { id } = await openBench(lab, bounds);
    const found = await read(new Archive(lab, id));
    if (found.missing.length === 0) return found;
    dropBench(lab, bounds);
    return await withFolders(lab, bounds, read);
  } catch (error) {
    if (error instanceof MissingFolder) return undefined;
    throw error;
  }
}

export async function loadProject(lab: AnyLab, unit: Unit, units: Unit[], shared = false): Promise<Project> {
  const start = filesOf(unit);
  if (!start) throw new NoFiles(`${unit.name} does not come from a Compose file`);
  if (/^[A-Za-z]:\\/.test(start.folder))
    throw new NoFiles('Compose files on a Windows drive cannot be changed from here');
  const first = start.entries[0]!;
  const home = parentOf(first);
  const named = unit.labels[compose.envFiles]
    ?.split(',')
    .filter(Boolean)
    .map((name) => resolvePath(start.folder, name));
  const envs = named ?? [`${start.folder}/.env`];
  let bounds: Bound[] = [{ from: places.get(home) ?? home, to: home }];
  let searched = false;
  for (let round = 0; round < 6; round++) {
    const found = await attempt(lab, bounds, start, envs, shared);
    if (!found || found.missing.includes(first)) {
      const place = searched ? undefined : await findPlace(lab, home, units, first);
      if (!place) throw gone(first);
      searched = true;
      bounds = [place];
      continue;
    }
    const more = await Promise.all(
      found.outside
        .filter((folder, _index, all) => !all.some((other) => other !== folder && covers(other, folder)))
        .map((folder) => findPlace(lab, folder, units)),
    );
    const extra = more.filter((place) => place !== undefined);
    if (extra.length === 0) {
      if (found.missing.length > 0) throw gone(found.missing[0]!);
      return { ...found.project, bounds };
    }
    bounds = [...bounds, ...extra];
  }
  throw new Error(`The Compose files of ${start.name} include each other too deep`);
}
