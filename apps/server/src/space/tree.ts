import { constants, zstdCompressSync, zstdDecompressSync } from 'node:zlib';
import { isDownload, moved, partsOf } from './paths.ts';
import type { FileRow, LinkRow, NodeRow } from './script/read.ts';

export interface Branch {
  name: string;
  bytes: number;
  files: number;
  entries: number;
  changed: number;
  leaf: boolean;
  kids: Map<string, Branch>;
}
export interface Unit {
  path: string;
  nodes: NodeRow[];
  files: FileRow[];
  links: LinkRow[];
}
export interface Measured {
  mount: string;
  shows: string;
  units: Unit[];
}

const branch = (name: string): Branch => ({
  name,
  bytes: 0,
  files: 0,
  entries: 0,
  changed: 0,
  leaf: false,
  kids: new Map(),
});
export const find = (tree: Branch, path: string): Branch | undefined => {
  let now: Branch | undefined = tree;
  for (const part of partsOf(path)) now = now?.kids.get(part);
  return now;
};
export const lineTo = (tree: Branch, path: string): Branch[] => {
  const line = [tree];
  for (const part of partsOf(path)) {
    const next = line.at(-1)!.kids.get(part);
    if (!next) break;
    line.push(next);
  }
  return line;
};
const reach = (tree: Branch, path: string) => {
  const line = [tree];
  for (const part of partsOf(path)) {
    const last = line.at(-1)!;
    let next = last.kids.get(part);
    if (!next) last.kids.set(part, (next = branch(part)));
    line.push(next);
  }
  return line;
};

export const shrink = (tree: Branch, path: string, bytes: number, files = 0) => {
  for (const one of lineTo(tree, path)) {
    one.bytes = Math.max(0, one.bytes - bytes);
    one.files = Math.max(0, one.files - files);
  }
};

const linked = (tree: Branch, { units, mount, shows }: Measured, least: number) => {
  const groups = new Map<string, LinkRow[]>();
  for (const link of units.flatMap((unit) => unit.links)) {
    const group = groups.get(link.inode);
    if (group) group.push(link);
    else groups.set(link.inode, [link]);
  }
  for (const group of groups.values()) {
    const best = group.find((link) => !isDownload(link.path)) ?? group[0]!;
    const line = reach(tree, moved(best.path, mount, shows));
    for (const one of line) {
      one.bytes += best.bytes;
      one.changed = Math.max(one.changed, best.changed);
    }
    const last = line.at(-1)!;
    last.leaf = true;
    last.files = 1;
    if (best.bytes < least) line.at(-2)?.kids.delete(last.name);
  }
};

export const plant = (measured: Measured[], least: number): Branch => {
  const tree = branch('');
  for (const one of measured) {
    const { mount, shows, units } = one;
    for (const unit of units) {
      for (const node of unit.nodes) {
        const at = reach(tree, moved(node.path, mount, shows)).at(-1)!;
        at.bytes += node.bytes;
        at.files += node.files;
        at.entries += node.entries;
        at.changed = Math.max(at.changed, node.changed);
      }
      const whole = unit.nodes.find((node) => node.path === unit.path);
      if (whole)
        for (const above of reach(tree, moved(unit.path, mount, shows)).slice(0, -1)) {
          above.bytes += whole.bytes;
          above.files += whole.files;
          above.changed = Math.max(above.changed, whole.changed);
        }
      for (const file of unit.files) {
        if (file.bytes < least) continue;
        const path = moved(file.path, mount, shows);
        const line = lineTo(tree, path);
        if (line.length !== partsOf(path).length) continue;
        const leaf = branch(partsOf(path).at(-1)!);
        line.at(-1)!.kids.set(leaf.name, Object.assign(leaf, { ...file, name: leaf.name, files: 1, leaf: true }));
      }
    }
    linked(tree, one, least);
  }
  return tree;
};

export const count = (tree: Branch): number => {
  let sum = 1;
  for (const kid of tree.kids.values()) sum += count(kid);
  return sum;
};
export const prune = (tree: Branch, most: number): Branch => {
  const sizes: number[] = [];
  const collect = (at: Branch) => {
    for (const kid of at.kids.values()) {
      sizes.push(kid.bytes);
      collect(kid);
    }
  };
  collect(tree);
  if (sizes.length <= most) return tree;
  const limit = sizes.sort((a, b) => b - a)[most]!;
  const copy = (at: Branch): Branch => ({
    ...at,
    kids: new Map([...at.kids].filter(([, kid]) => kid.bytes > limit).map(([name, kid]) => [name, copy(kid)])),
  });
  return copy(tree);
};

type Packed = [name: string, bytes: number, files: number, entries: number, changed: number, kids: Packed[] | 1];
const fold = (at: Branch): Packed => [
  at.name,
  Math.round(at.bytes),
  at.files,
  at.entries,
  Math.round(at.changed / 1000),
  at.leaf ? 1 : [...at.kids.values()].map(fold),
];
const unfold = ([name, bytes, files, entries, changed, kids]: Packed): Branch => ({
  name,
  bytes,
  files,
  entries,
  changed: changed * 1000,
  leaf: kids === 1,
  kids: new Map(kids === 1 ? [] : kids.map((kid) => [kid[0], unfold(kid)])),
});
export const squeeze = (value: unknown): Uint8Array =>
  zstdCompressSync(JSON.stringify(value), { params: { [constants.ZSTD_c_compressionLevel]: 9 } });
export const stretch = <T>(bytes: Uint8Array): T => JSON.parse(zstdDecompressSync(bytes).toString('utf8')) as T;
export const pack = (tree: Branch) => squeeze(fold(tree));
export const unpack = (bytes: Uint8Array) => unfold(stretch<Packed>(bytes));
