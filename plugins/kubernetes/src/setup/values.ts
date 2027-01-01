import type { Setup, YamlEdit } from '@labstead/sdk';
import type { Raw } from '../api/objects.ts';
import { parseImage } from '../read/words.ts';
import { resourceEdits, set } from './fields.ts';

type Path = (string | number)[];
const isMap = (value: unknown): value is Record<string, Raw> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function* walk(value: Raw, path: Path = []): Generator<{ path: Path; value: Record<string, Raw> }> {
  if (!isMap(value)) return;
  yield { path, value };
  for (const [key, one] of Object.entries(value)) yield* walk(one, [...path, key]);
}

interface ImageSpot {
  path: Path;
  tagKey?: string;
  repositoryKey?: string;
  whole?: boolean;
}

const plainName = (name: string) => name.replace(/^(docker\.io\/)?(library\/)?/, '');

export function findImage(values: Raw, image: string): ImageSpot | undefined {
  const { name, base, tag } = parseImage(image);
  const spots: (ImageSpot & { score: number })[] = [];
  for (const { path, value } of walk(values)) {
    if (typeof value.image === 'string') {
      const own = parseImage(value.image);
      if (plainName(own.name) === plainName(name))
        spots.push({
          path: [...path, 'image'],
          whole: own.tag !== undefined,
          ...(own.tag === undefined && value.tag !== undefined ? { tagKey: 'tag' } : {}),
          score: 2,
        });
    }
    const repositoryKey = ['repository', 'repo', 'name'].find(
      (key) => typeof value[key] === 'string' && parseImage(value[key]).base === base,
    );
    const tagKey =
      ['tag', 'version', 'imageTag'].find((key) => value[key] !== undefined) ??
      (path.at(-1) === 'image' ? 'tag' : undefined);
    if (!tagKey) continue;
    if (repositoryKey)
      spots.push({
        path,
        tagKey,
        repositoryKey,
        score: plainName(name).endsWith(plainName(value[repositoryKey])) ? 3 : 2,
      });
    else if (path.at(-1) === 'image' && String(value[tagKey] ?? '') === tag) spots.push({ path, tagKey, score: 1 });
  }
  return spots.sort((a, b) => b.score - a.score || a.path.length - b.path.length)[0];
}

const parentOfImage = (spot: ImageSpot | undefined): Path =>
  spot ? spot.path.slice(0, spot.path.at(-1) === 'image' ? -1 : spot.path.length) : [];
const at = (value: Raw, path: Path): Raw => path.reduce((one, key) => one?.[key], value);

function findNear(values: Raw, from: Path, keys: string[]): Path | undefined {
  for (let size = from.length; size >= 0; size--) {
    const holder = at(values, from.slice(0, size));
    const key = keys.find((one) => holder?.[one] !== undefined);
    if (key) return [...from.slice(0, size), key];
  }
  return undefined;
}

export interface ValuesAnswer {
  edits: YamlEdit[];
  missing: (keyof Setup)[];
}

export function valueEdits(
  values: Raw,
  defaults: Raw | undefined,
  image: string,
  change: Partial<Setup>,
): ValuesAnswer {
  const edits: YamlEdit[] = [];
  const missing: (keyof Setup)[] = [];
  const spot = findImage(values, image) ?? (defaults && findImage(defaults, image));
  const home = parentOfImage(spot);
  const near = (keys: string[]) => findNear(values, home, keys) ?? (defaults && findNear(defaults, home, keys));
  if (change.image && change.image !== image) {
    const next = parseImage(change.image);
    if (!spot) missing.push('image');
    else if (spot.whole) edits.push(set(spot.path, change.image));
    else {
      const moved = next.name !== parseImage(image).name;
      if (moved && !spot.repositoryKey) missing.push('image');
      else {
        if (moved) edits.push(set([...spot.path, spot.repositoryKey!], next.name));
        edits.push(set([...spot.path, spot.tagKey!], next.tag ?? 'latest'));
        if (at(values, [...spot.path, 'digest']))
          edits.push(
            next.digest ? set([...spot.path, 'digest'], next.digest) : { path: [...spot.path, 'digest'], remove: true },
          );
      }
    }
  }
  if (change.memory !== undefined || change.reserved !== undefined || change.cpu !== undefined) {
    const path = near(['resources']) ?? (spot ? [...home, 'resources'] : ['resources']);
    edits.push(...resourceEdits(path, at(values, path), change));
  }
  if (change.replicas !== undefined) {
    const path = near(['replicaCount', 'replicas']);
    if (path) edits.push(set(path, change.replicas));
    else missing.push('replicas');
  }
  if (change.variables) {
    const path = near(['env', 'extraEnv', 'extraEnvVars', 'environment']);
    const now = path && at(values, path);
    const wanted = change.variables.filter(({ value }) => value !== undefined);
    if (!path || now === undefined) missing.push('variables');
    else if (Array.isArray(now)) {
      const names = new Set(change.variables.map(({ name }) => name));
      for (const { name } of now) if (!names.has(name)) edits.push({ path: [...path, { name }], remove: true });
      for (const { name, value } of wanted)
        if (now.find((one: Raw) => one.name === name)?.value !== value)
          edits.push(set([...path, { name }], { name, value: value! }));
    } else {
      const names = new Set(change.variables.map(({ name }) => name));
      for (const name of Object.keys(now)) if (!names.has(name)) edits.push({ path: [...path, name], remove: true });
      for (const { name, value } of wanted) if (String(now[name]) !== value) edits.push(set([...path, name], value!));
    }
  }
  if (change.storage) {
    for (const { name, size } of change.storage) {
      if (size === undefined) continue;
      const found = [...walk(values)].find(
        ({ path, value }) =>
          value.size !== undefined &&
          (path.some((part) => name.endsWith(String(part))) || /^(persistence|storage)$/.test(String(path.at(-1)))),
      );
      if (found) edits.push(set([...found.path, 'size'], writeGi(size)));
      else missing.push('storage');
    }
  }
  for (const key of ['wait', 'machines', 'reach', 'restart'] as const) if (change[key] !== undefined) missing.push(key);
  return { edits, missing };
}

const writeGi = (bytes: number) => (bytes % 2 ** 30 === 0 ? `${bytes / 2 ** 30}Gi` : `${Math.ceil(bytes / 2 ** 20)}Mi`);
