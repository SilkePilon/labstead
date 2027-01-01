import { isDeepStrictEqual } from 'node:util';
import type { FileFault } from '@labstead/protocol';
import type { Json } from '@labstead/sdk';
import {
  Document,
  isCollection,
  isMap,
  isPair,
  isScalar,
  isSeq,
  LineCounter,
  type Node,
  parseDocument,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';

export interface ReadFile {
  values: Record<string, Json | undefined>;
  faults: FileFault[];
  line(...path: (string | number)[]): number;
}
const keyOf = (key: unknown) => String(isScalar(key) ? key.value : key);
const firstWord = (value: unknown) => (typeof value === 'string' ? value.split(/[\s(]/)[0] : undefined);

export const readDocument = (text: string): ReadFile => {
  const counter = new LineCounter();
  const document = parseDocument(text, { lineCounter: counter, prettyErrors: false });
  const faults = [...document.errors].map((error) => ({
    line: counter.linePos(error.pos[0]).line,
    text: error.message.split('\n')[0]!.slice(0, 160),
  }));
  const line = (...path: (string | number)[]) => {
    let at = 1;
    let node: unknown = document.contents;
    for (const step of path) {
      if (isMap(node)) {
        const pair = node.items.find((item) => keyOf(item.key) === String(step));
        if (!pair) break;
        const range = (pair.key as Node | null)?.range;
        if (range) at = counter.linePos(range[0]).line;
        node = pair.value;
      } else if (isSeq(node)) {
        node = node.items[Number(step)];
        const range = (node as Node | undefined)?.range;
        if (!range) break;
        at = counter.linePos(range[0]).line;
      } else break;
    }
    return at;
  };
  if (faults.length) return { values: {}, faults, line };
  let values: unknown;
  try {
    values = document.toJS({ maxAliasCount: 50 });
  } catch {
    return { values: {}, faults: [{ line: 1, text: 'This file refers to itself too often' }], line };
  }
  if (values === null || values === undefined) return { values: {}, faults, line };
  if (typeof values !== 'object' || Array.isArray(values))
    return { values: {}, faults: [{ line: 1, text: 'Expected “name: value”' }], line };
  return { values: values as Record<string, Json>, faults, line };
};

const merge = (document: Document, node: unknown, value: Json): unknown => {
  const now = isCollection(node) || isScalar(node) ? node.toJS(document) : undefined;
  if (now !== undefined && isDeepStrictEqual(now, value)) return node;
  if (isMap(node) && value && typeof value === 'object' && !Array.isArray(value))
    return mergeMap(document, node, value);
  if (isSeq(node) && Array.isArray(value)) return mergeList(document, node, value);
  if (isScalar(node) && (value === null || typeof value !== 'object')) {
    node.value = value;
    return node;
  }
  return document.createNode(value);
};
const mergeMap = (document: Document, map: YAMLMap, value: Record<string, Json | undefined>) => {
  map.items = map.items.filter((pair) => value[keyOf(pair.key)] !== undefined);
  for (const [key, one] of Object.entries(value)) {
    if (one === undefined) continue;
    const pair = map.items.find((item) => isPair(item) && keyOf(item.key) === key);
    if (pair) pair.value = merge(document, pair.value, one) as typeof pair.value;
    else map.add(document.createPair(key, one));
  }
  return map;
};
const mergeList = (document: Document, list: YAMLSeq, value: Json[]) => {
  const left = [...list.items] as Node[];
  const take = (fits: (now: unknown) => boolean) => {
    const at = left.findIndex((item) => fits(item.toJS(document)));
    return at < 0 ? undefined : left.splice(at, 1)[0];
  };
  const same = value.map((one) => take((now) => isDeepStrictEqual(now, one)));
  list.items = value.map((one, at) => {
    const word = firstWord(one);
    const near = same[at] ?? (word ? take((now) => firstWord(now) === word) : undefined);
    return near ? merge(document, near, one) : document.createNode(one);
  });
  return list;
};

const spaced = (document: Document) => {
  if (!isMap(document.contents)) return;
  let before = false;
  document.contents.items.forEach((pair, at) => {
    const wide = isCollection(pair.value);
    const key = pair.key as Node & { spaceBefore?: boolean };
    if (at && (wide || before) && !document.contents?.commentBefore?.endsWith('\n')) key.spaceBefore = true;
    before = wide;
  });
};
export const writeDocument = (values: Record<string, Json | undefined>, old: string | null): string => {
  const document = old ? parseDocument(old) : new Document({});
  if (document.errors.length || !isMap(document.contents)) return writeDocument(values, null);
  mergeMap(document, document.contents, values);
  spaced(document);
  return document.toString({ lineWidth: 0 });
};
