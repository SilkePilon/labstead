import { HostError } from '@labstead/sdk/runtime';
import { type Document, isAlias, isMap, isScalar, isSeq, type Node, type Pair, type YAMLMap, type YAMLSeq } from 'yaml';

export type Match = Record<string, string>;
export type Segment = string | number | Match;
export type Path = Segment[];

export interface Found {
  kind: 'found';
  parent: YAMLMap | YAMLSeq | undefined;
  index: number;
  node: Node | null;
  flow: boolean;
}
export interface Missing {
  kind: 'missing';
  parent: Node | null;
  at: number;
  flow: boolean;
  holder: Found;
}
export interface Behind {
  kind: 'behind';
  at: number;
  holder: Found;
}
export type Spot = Found | Missing | Behind;

export const isMatch = (segment: Segment | undefined): segment is Match =>
  typeof segment === 'object' && segment !== null;

export function readDeep(value: unknown, name: string): unknown {
  if (value === null || typeof value !== 'object') return undefined;
  if (Object.hasOwn(value, name)) return (value as Record<string, unknown>)[name];
  const dot = name.indexOf('.');
  return dot < 0 ? undefined : readDeep((value as Record<string, unknown>)[name.slice(0, dot)], name.slice(dot + 1));
}

export const fitsMatch = (value: unknown, match: Match): boolean =>
  Object.entries(match).every(([name, wanted]) => {
    const found = readDeep(value, name);
    return found !== undefined && found !== null && `${found}` === `${wanted}`;
  });

const keyText = ({ key }: Pair): string => {
  const value = isScalar(key) ? key.value : key;
  return typeof value === 'symbol' ? (value.description ?? '') : `${value}`;
};

export function findIndex(document: Document, node: YAMLMap | YAMLSeq, segment: Segment): number {
  if (isMap(node)) {
    if (isMatch(segment)) throw new HostError('input', 'A match only works for the entries of a list');
    return node.items.findIndex((pair) => keyText(pair) === `${segment}`);
  }
  if (typeof segment === 'number') return segment >= 0 && segment < node.items.length ? segment : -1;
  if (!isMatch(segment)) return node.items.findIndex((item) => isScalar(item) && `${item.value}` === segment);
  return node.items.findIndex((item) => fitsMatch((item as Node).toJS(document), segment));
}

export function locate(document: Document, path: Path): Spot {
  let spot: Found = { kind: 'found', parent: undefined, index: 0, node: document.contents as Node | null, flow: false };
  for (let at = 0; at < path.length; at++) {
    const { node } = spot;
    if (isAlias(node)) return { kind: 'behind', at, holder: spot };
    if (node === null || (isScalar(node) && node.value === null)) {
      return { kind: 'missing', parent: null, at, flow: spot.flow, holder: spot };
    }
    if (!isMap(node) && !isSeq(node))
      throw new HostError('input', `${showPath(path.slice(0, at))} is not a list or a map`);
    const flow = spot.flow || node.flow === true;
    const index = findIndex(document, node, path[at]!);
    if (index < 0) return { kind: 'missing', parent: node, at, flow, holder: spot };
    const entry = node.items[index];
    const value = (isMap(node) ? (entry as Pair).value : entry) as Node | null;
    spot = { kind: 'found', parent: node, index, node: value, flow };
  }
  return spot;
}

export const showPath = (path: Path): string =>
  path.map((segment) => (isMatch(segment) ? Object.values(segment).join(' ') : `${segment}`)).join('.') || 'The file';
