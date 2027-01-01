import { HostError } from '@labstead/sdk';
import type { AnyLab } from '../api/client.ts';
import type { Raw, Thing } from '../api/objects.ts';

export interface Doc {
  path: string;
  thing: Thing;
  text: string;
}

const MOST_FILES = 150;
const MOST_SIZE = 300_000;
const AT_ONCE = 6;
const isYaml = (path: string) => /\.ya?ml$/.test(path);

const join = (folder: string, path: string): string => {
  const parts: string[] = [];
  for (const part of `${folder}/${path}`.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '' && part !== '.') parts.push(part);
  }
  return parts.join('/');
};
export const cleanPath = (path: string | undefined): string => join('', path ?? '');
const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));

export class Repo {
  readonly url: string;
  readonly ref: string | undefined;
  readonly #lab: AnyLab;
  #texts = new Map<string, Promise<string>>();
  #trees = new Map<string, Promise<{ path: string; size: number }[]>>();

  constructor(lab: AnyLab, url: string, ref: string | undefined) {
    this.#lab = lab;
    this.url = url;
    this.ref = ref && ref !== 'HEAD' ? ref : undefined;
  }

  tree(path: string): Promise<{ path: string; size: number }[]> {
    const known = this.#trees.get(path);
    if (known) return known;
    const reading = this.#lab.git.tree(this.url, { ...(this.ref ? { ref: this.ref } : {}), ...(path ? { path } : {}) });
    this.#trees.set(path, reading);
    return reading;
  }

  text(path: string): Promise<string> {
    const known = this.#texts.get(path);
    if (known) return known;
    const reading = this.#lab.git.read(this.url, path, this.ref);
    this.#texts.set(path, reading);
    return reading;
  }

  async docs(path: string): Promise<Doc[]> {
    const text = await this.text(path);
    if (/\{\{/.test(text)) return [];
    const things = await this.#lab.yaml.parse<Raw[]>(text, { all: true }).catch(() => []);
    return things.filter((thing) => thing?.kind).map((thing) => ({ path, thing, text }));
  }

  async find(folder: string, hints: string[], fits: (doc: Doc) => boolean): Promise<Doc | undefined> {
    const files = (await this.tree(folder))
      .filter(({ path, size }) => isYaml(path) && size < MOST_SIZE)
      .map(({ path }) => path);
    const score = (path: string) =>
      hints.reduce(
        (total, hint, index) =>
          total + (path.toLowerCase().includes(hint.toLowerCase()) ? hints.length - index + 1 : 0),
        0,
      );
    const ordered = files.sort((a, b) => score(b) - score(a) || a.length - b.length).slice(0, MOST_FILES);
    for (let at = 0; at < ordered.length; at += AT_ONCE) {
      const found = await Promise.all(ordered.slice(at, at + AT_ONCE).map((path) => this.docs(path)));
      const match = found.flat().find(fits);
      if (match) return match;
    }
    return undefined;
  }

  async kustomization(folder: string): Promise<{ path: string; value: Raw } | undefined> {
    const files = await this.tree(folder);
    const path = ['kustomization.yaml', 'kustomization.yml', 'Kustomization']
      .map((name) => join(folder, name))
      .find((name) => files.some((file) => file.path === name));
    return path ? { path, value: await this.#lab.yaml.parse(await this.text(path)) } : undefined;
  }
}

export interface Layer {
  folder: string;
  path: string;
  value: Raw;
}
export interface Rendered {
  files: string[];
  layers: Layer[];
}

export async function readKustomize(repo: Repo, folder: string, depth = 0): Promise<Rendered> {
  const found = await repo.kustomization(folder);
  if (!found || depth > 6) return { files: [], layers: [] };
  const { resources = [], bases = [], components = [] } = found.value ?? {};
  const files: string[] = [];
  const layers: Layer[] = [{ folder, path: found.path, value: found.value ?? {} }];
  for (const entry of [...resources, ...bases, ...components] as string[]) {
    if (/^(https?:|git@|github\.com)/.test(entry)) continue;
    const path = join(folder, entry);
    if (isYaml(path)) files.push(path);
    else {
      const inner = await readKustomize(repo, path, depth + 1);
      files.push(...inner.files);
      layers.push(...inner.layers);
    }
  }
  return { files, layers };
}

export interface Match {
  kind: string;
  name: string;
  space?: string | undefined;
}
const named = ({ kind, name }: Match, { value }: Layer | { value: Raw }) => {
  const { namePrefix = '', nameSuffix = '' } = value ?? {};
  return (thing: Thing) =>
    thing.kind === kind &&
    (thing.metadata?.name === name || `${namePrefix}${thing.metadata?.name}${nameSuffix}` === name);
};

export interface Found {
  repo: Repo;
  doc: Doc;
  patches: Doc[];
  layers: Layer[];
}

const patchPaths = ({ folder, value }: Layer): string[] =>
  [...(value.patches ?? []).map(({ path }: { path?: string }) => path), ...(value.patchesStrategicMerge ?? [])]
    .filter((path) => typeof path === 'string' && isYaml(path))
    .map((path) => join(folder, path));

export async function findManifest(
  repo: Repo,
  folder: string,
  match: Match,
  hints: string[],
): Promise<Found | undefined> {
  const { files, layers } = await readKustomize(repo, folder);
  if (layers.length > 0) {
    const fits = named(match, layers[0]!);
    const docs: Doc[] = [];
    for (let at = 0; at < files.length; at += AT_ONCE)
      docs.push(
        ...(await Promise.all(files.slice(at, at + AT_ONCE).map((path) => repo.docs(path).catch(() => [])))).flat(),
      );
    const doc = docs.find(({ thing }) => fits(thing));
    if (!doc) return undefined;
    const patches = (
      await Promise.all([...new Set(layers.flatMap(patchPaths))].map((path) => repo.docs(path).catch(() => [])))
    )
      .flat()
      .filter(({ thing }) => thing.kind === match.kind && thing.metadata?.name === doc.thing.metadata.name);
    return { repo, doc, patches, layers };
  }
  const doc = await repo.find(
    folder,
    hints,
    ({ thing }) =>
      thing.kind === match.kind &&
      thing.metadata?.name === match.name &&
      (!match.space || !thing.metadata.namespace || thing.metadata.namespace === match.space),
  );
  return doc && { repo, doc, patches: [], layers: [] };
}

export const noRepo = (url: string) =>
  new HostError('missing', `No connection can read ${url}. Connect the git service first`);
export { folderOf, join };
