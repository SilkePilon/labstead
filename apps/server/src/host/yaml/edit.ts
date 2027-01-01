import { isDeepStrictEqual } from 'node:util';
import type { YamlEdit } from '@labstead/sdk';
import { HostError } from '@labstead/sdk/runtime';
import { type Document, isAlias, isMap, isScalar, isSeq, type Node, Pair, parseAllDocuments, Scalar } from 'yaml';
import { findIndex, fitsMatch, isMatch, locate, type Path, showPath } from './locate.ts';
import { Rewriter } from './rewrite.ts';
import { readStyle } from './style.ts';
import { difference, isObject, nest, type Plain, type Step, withMatch } from './values.ts';

const reading = { merge: true, logLevel: 'silent' } as const;

function readAll(text: string): Document.Parsed[] {
  const documents = [...parseAllDocuments(text, reading)] as Document.Parsed[];
  const problem = documents.flatMap(({ errors }) => errors)[0];
  if (problem) throw new HostError('input', `The YAML has a mistake: ${problem.message.split('\n')[0]}`);
  return documents;
}

function choose(documents: Document.Parsed[], path: Path): { number: number; rest: Path } {
  const [first, ...rest] = path;
  const root = documents[0]?.contents;
  if (documents.length < 2 && !(isMap(root) && (isMatch(first) || first === 0))) return { number: 0, rest: path };
  if (typeof first === 'number' && first < documents.length) return { number: first, rest };
  const number = isMatch(first) ? documents.findIndex((document) => fitsMatch(document.toJS(), first)) : -1;
  if (number >= 0) return { number, rest };
  throw new HostError(
    'missing',
    `The file has ${documents.length} parts, and ${showPath(path.slice(0, 1))} is none of them`,
  );
}

const plainOf = (document: Document, node: Node | null): Plain =>
  node === null ? null : (node.toJS(document) as Plain);

function change(text: string, step: Step): { text: string; expected: Plain } {
  const documents = readAll(text);
  const document = documents[0];
  if (!document)
    return {
      text: new Rewriter(text, readStyle(text, [])).replace(
        emptySpot,
        nest(step.path, (step as { value: Plain }).value),
      ),
      expected: null,
    };
  const writer = new Rewriter(text, readStyle(text, documents));
  const spot = locate(document, step.path);
  const done = (next: string) => ({ text: next, expected: expect(document, step) });
  if (step.do === 'insert') {
    if (spot.kind !== 'found' || !isSeq(spot.node))
      throw new HostError('input', `${showPath(step.path)} is not a list`);
    return done(writer.addItem(spot.node, step.at, step.value, spot.flow || spot.node.flow === true));
  }
  if (step.do === 'remove') {
    if (spot.kind !== 'found') return { text, expected: document.toJS() };
    const { parent } = spot;
    if (parent && parent.items.length > 1) return done(writer.remove(spot));
    if (!parent) return done(writer.replace(spot, null));
    return done(writer.replace(locate(document, step.path.slice(0, -1)) as typeof spot, isSeq(parent) ? [] : {}));
  }
  if (spot.kind === 'found') return done(writer.replace(spot, step.value));
  const rest = step.path.slice(spot.at);
  if (
    spot.kind === 'missing' &&
    spot.parent &&
    (isMap(spot.parent) || isSeq(spot.parent)) &&
    spot.parent.items.length > 0
  ) {
    const value = nest(rest.slice(1), step.value);
    const [first] = rest;
    if (isSeq(spot.parent)) {
      const entry = isMatch(first) ? withMatch(first, value) : value;
      return done(writer.addItem(spot.parent, spot.parent.items.length, entry, spot.flow));
    }
    return done(writer.addKey(spot.parent, `${first}`, value, spot.flow));
  }
  return done(writer.replace(spot.holder, nest(rest, step.value)));
}

const emptySpot = { kind: 'found', parent: undefined, index: 0, node: null, flow: false } as const;

function expect(document: Document, step: Step): Plain {
  const { path } = step;
  const spot = locate(document, path);
  const fresh = (value: Plain, old?: Node | null) => {
    const node = document.createNode(value, { aliasDuplicateObjects: false }) as Node;
    const anchor = old && !isAlias(old) ? (old as Scalar).anchor : undefined;
    if (anchor) (node as Scalar).anchor = anchor;
    return node;
  };
  const put = (holder: typeof spot & { kind: 'found' }, value: Plain) => {
    const node = fresh(value, holder.node);
    if (!holder.parent) document.contents = node as never;
    else if (isMap(holder.parent)) holder.parent.items[holder.index]!.value = node;
    else holder.parent.items[holder.index] = node;
  };
  if (step.do === 'insert') {
    if (spot.kind === 'found' && isSeq(spot.node)) spot.node.items.splice(step.at, 0, fresh(step.value));
  } else if (step.do === 'remove') {
    if (spot.kind === 'found') {
      if (spot.parent) spot.parent.items.splice(spot.index, 1);
      else document.contents = fresh(null) as never;
    }
  } else if (spot.kind === 'found') put(spot, step.value);
  else {
    const rest = path.slice(spot.at);
    const parent = spot.kind === 'missing' ? spot.parent : null;
    const value = nest(rest.slice(1), step.value);
    const [first] = rest;
    if (isSeq(parent)) parent.items.push(fresh(isMatch(first) ? withMatch(first, value) : value));
    else if (isMap(parent)) parent.items.push(new Pair(new Scalar(first), fresh(value)));
    else put(spot.holder, nest(rest, step.value));
  }
  return document.toJS() as Plain;
}

function setDeep(value: Plain, path: Path, step: Step): Plain {
  const copy = structuredClone(value);
  let at: Plain = copy;
  for (const [index, segment] of path.entries()) {
    const last = index === path.length - 1;
    const list = Array.isArray(at);
    const key = list ? listIndex(at as Plain[], segment) : `${segment}`;
    const holder = at as Record<string | number, Plain>;
    if (last && step.do === 'remove') {
      if (list) (at as Plain[]).splice(key as number, 1);
      else delete holder[key];
    } else if (last) holder[key] = (step as { value: Plain }).value;
    else {
      if (holder[key] === undefined || holder[key] === null) {
        holder[key] = nest(path.slice(index + 1), (step as { value: Plain }).value);
        return copy;
      }
      at = holder[key];
    }
  }
  return copy;
}

function listIndex(list: Plain[], segment: Path[number]): number {
  if (typeof segment === 'number') return Math.min(segment, list.length);
  const index = list.findIndex((entry) => (isMatch(segment) ? fitsMatch(entry, segment) : `${entry}` === segment));
  return index < 0 ? list.length : index;
}

function plan(text: string, { path, value, remove }: { path: Path; value?: Plain; remove?: boolean }): Step[] {
  const document = readAll(text)[0];
  const step: Step = remove ? { do: 'remove', path } : { do: 'set', path, value: value ?? null };
  if (!document) return remove ? [] : [step];
  const spot = locate(document, path);
  if (spot.kind === 'behind') {
    const whole = plainOf(document, spot.holder.node);
    return [{ do: 'set', path: path.slice(0, spot.at), value: setDeep(whole, path.slice(spot.at), step) }];
  }
  if (spot.kind === 'missing') {
    if (remove && !isMap(spot.parent)) return [];
    if (!isMap(spot.parent)) return [step];
    const merged = (plainOf(document, spot.parent) as Record<string, Plain>)[`${path[spot.at]}`];
    const rest = path.slice(spot.at + 1);
    if (merged === undefined) return remove ? [] : [step];
    if (rest.length === 0) {
      if (remove)
        throw new HostError(
          'input',
          `${showPath(path)} comes from a shared part of the file and cannot be removed here`,
        );
      return [step];
    }
    if (!isObject(merged) && !Array.isArray(merged)) return [step];
    return [{ do: 'set', path: path.slice(0, spot.at + 1), value: setDeep(merged, rest, step) }];
  }
  if (step.do !== 'set') return [step];
  const hasMerge = isMap(spot.node) && findIndex(document, spot.node, '<<') >= 0;
  if (isAlias(spot.node) || hasMerge) return [step];
  const before = plainOf(document, spot.node);
  if (isScalar(spot.node) && spot.node.value !== null) return isDeepStrictEqual(before, step.value) ? [] : [step];
  return difference(before, step.value, path);
}

function check(before: string, after: string, expected: Plain): boolean {
  const documents = parseAllDocuments(after, reading) as Document.Parsed[];
  if (documents.length > 1 || documents.some(({ errors }) => errors.length > 0)) return false;
  return readAll(before).length === 0 || isDeepStrictEqual(documents[0]?.toJS() ?? null, expected);
}

function apply(text: string, edit: YamlEdit): string {
  const refusal = new HostError(
    'input',
    `${showPath(edit.path)} cannot be changed without breaking another part of the file`,
  );
  let current = text;
  try {
    for (const step of plan(text, edit as { path: Path; value?: Plain; remove?: boolean })) {
      const next = change(current, step);
      if (!check(current, next.text, next.expected)) throw refusal;
      current = next.text;
    }
  } catch (error) {
    throw error instanceof HostError ? error : refusal;
  }
  return current;
}

export function editYaml(given: string, edits: YamlEdit[]): string {
  const windows = given.includes('\r\n') && !/[^\r]\n/.test(given);
  let text = windows ? given.replaceAll('\r\n', '\n') : given;
  for (const edit of edits) {
    const documents = readAll(text);
    const { number, rest } = choose(documents, edit.path as Path);
    const from = number === 0 ? 0 : documents[number]!.range[0];
    const to = documents[number + 1]?.range[0] ?? text.length;
    text = text.slice(0, from) + apply(text.slice(from, to), { ...edit, path: rest }) + text.slice(to);
  }
  return windows ? text.replaceAll('\n', '\r\n') : text;
}
