import {
  isCollection,
  isMap,
  isScalar,
  isSeq,
  type Node,
  type Pair,
  Scalar,
  stringify,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';
import type { Found } from './locate.ts';
import { colonOf, columnOf, endOf, lineEnd, lineStart, type Style, writing } from './style.ts';
import { isObject, type Plain } from './values.ts';

const isLarge = (value: Plain) =>
  (Array.isArray(value) && value.length > 0) || (isObject(value) && Object.keys(value).length > 0);
const splice = (text: string, from: number, to: number, put: string) => text.slice(0, from) + put + text.slice(to);
const pad = (text: string, column: number) => {
  const margin = ' '.repeat(column);
  return text
    .split('\n')
    .map((line, index) => (index === 0 || line === '' ? line : margin + line))
    .join('\n');
};
const options = (style: Style) =>
  ({ ...writing(style), compat: 'yaml-1.1', version: '1.2', aliasDuplicateObjects: false }) as const;

function like(value: Plain, other: Node | null): Plain | Scalar {
  const type = isScalar(other) ? other.type : undefined;
  if (typeof value !== 'string' || (type !== 'QUOTE_DOUBLE' && type !== 'QUOTE_SINGLE')) return value;
  return Object.assign(new Scalar(value), { type });
}

export class Rewriter {
  #text: string;
  #style: Style;

  constructor(text: string, style: Style) {
    this.#text = text;
    this.#style = style;
  }

  replace(spot: Found, value: Plain): string {
    const { parent, index, node } = spot;
    if (!parent) return this.#replaceWhole(node, value);
    if (isMap(parent)) return this.#replaceAfter(spot, this.#afterKey(parent, index), this.#keyColumn(parent), value);
    return this.#replaceAfter(
      spot,
      this.#dashOf(parent, index, spot.flow) + 1,
      columnOf(this.#text, parent.range![0]),
      value,
    );
  }

  addKey(map: YAMLMap, key: string, value: Plain, flow: boolean): string {
    if (flow)
      return this.#addInFlow(
        map,
        this.#flow({ [key]: value })
          .slice(1, -1)
          .trim(),
      );
    const column = columnOf(this.#text, map.range![0]);
    return this.#addAfter(endOf(this.#text, map), column, this.#block({ [key]: value }));
  }

  addItem(list: YAMLSeq, at: number, given: Plain, flow: boolean): string {
    const value = like(given, (list.items[at - 1] ?? null) as Node | null) as Plain;
    if (flow) return this.#addInFlow(list, this.#flow(value), at);
    const column = columnOf(this.#text, list.range![0]);
    const item = this.#block([value]);
    if (at > 0) return this.#addAfter(endOf(this.#text, list.items[at - 1] as Node), column, item);
    const from = list.range![0];
    return splice(this.#text, from, from, `${pad(item, column)}\n${' '.repeat(column)}`);
  }

  remove({ parent, index, flow }: Found): string {
    if (!parent) return '';
    const { from, end } = this.#extent(parent, index, flow);
    if (flow) return this.#removeInFlow(parent, index, from, end);
    const text = this.#text;
    const begin = lineStart(text, from);
    const next = index + 1 < parent.items.length ? this.#extent(parent, index + 1, flow).from : undefined;
    if (text.slice(begin, from).trim() !== '') {
      const between = next === undefined ? '' : text.slice(lineEnd(text, end), next);
      return between.trim() === '' && next !== undefined
        ? splice(text, from, next, '')
        : splice(text, text.slice(0, from).trimEnd().length, lineEnd(text, end), '');
    }
    const stop = lineEnd(text, end);
    if (stop === text.length) return splice(text, Math.max(0, begin - 1), stop, '');
    const gapBefore = begin === 0 || /\n[ \t]*\n$/.test(text.slice(0, begin));
    const gapAfter = /^[ \t]*\n/.exec(text.slice(stop + 1))?.[0];
    return splice(text, begin, stop + 1 + (gapBefore && gapAfter ? gapAfter.length : 0), '');
  }

  #replaceWhole(node: Node | null, value: Plain): string {
    if (!node?.range || (isScalar(node) && node.range[0] === node.range[1])) {
      const gap = this.#text === '' || this.#text.endsWith('\n') ? '' : '\n';
      return `${this.#text}${gap}${this.#block(value)}\n`;
    }
    return splice(this.#text, node.range[0], endOf(this.#text, node), this.#block(value));
  }

  #replaceAfter({ node, flow }: Found, after: number, column: number, value: Plain): string {
    const text = this.#text;
    const empty = !node?.range || (isScalar(node) && node.value === null && node.range[0] === node.range[1]);
    const from = empty ? after : node!.range![0];
    const end = empty ? after : endOf(text, node!);
    const props = empty ? '' : text.slice(after, from).replace(/(^|\s)![^\s]*(?=\s|$)/g, '$1');
    const oldBlock = node !== null && isCollection(node) && !node.flow;
    if (flow) return splice(text, after, end, ` ${`${props.trim()} ${this.#flow(value)}`.trim()}`);
    const multiline = typeof value === 'string' && value.includes('\n');
    if (!isLarge(value) && !multiline) {
      const written = this.#scalar(value, node);
      if (!oldBlock) return splice(text, after, end, `${props.trim() ? props.trimEnd() : ''} ${written}`);
      const line = text.slice(after, lineEnd(text, after));
      const comment = /\s#.*$/.exec(line)?.[0] ?? '';
      const anchor = /&\S+/.exec(props.split('\n')[0]!.replace(/\s#.*$/, ''))?.[0];
      return splice(text, after, lineEnd(text, end), `${anchor ? ` ${anchor}` : ''} ${written}${comment}`);
    }
    const anchor = /&\S+/.exec(props)?.[0];
    const lead = anchor ? ` ${anchor}` : '';
    const comment = empty || !oldBlock ? text.slice(end, lineEnd(text, end)) : '';
    const rest = comment.trim().startsWith('#') ? comment : '';
    const body = multiline ? this.#block({ x: value }).slice(2) : this.#below(value, text[after - 1] === '-');
    return splice(text, after, end + rest.length, `${lead}${rest && !multiline ? rest : ''}${pad(body, column)}`);
  }

  #below(value: Plain, inList: boolean): string {
    if (inList) return ` ${this.#block([value]).slice(1).trimStart()}`;
    return this.#block({ x: value }).slice(2);
  }

  #scalar(value: Plain, old: Node | null): string {
    if (value === null) return 'null';
    if (typeof value !== 'string') return stringify(value, options(this.#style)).trimEnd();
    return this.#block(like(value, old) as Plain, isScalar(old) && old.type === 'QUOTE_SINGLE' ? true : undefined);
  }

  #block(value: Plain, singleQuote = this.#style.singleQuotes): string {
    return stringify(value, { ...options(this.#style), singleQuote }).replace(/\n$/, '');
  }

  #flow(value: Plain): string {
    return stringify(value, { ...options(this.#style), collectionStyle: 'flow' })
      .replace(/\n\s*/g, ' ')
      .trim();
  }

  #addAfter(end: number, column: number, entry: string): string {
    const at = lineEnd(this.#text, end);
    return splice(this.#text, at, at, `\n${' '.repeat(column)}${pad(entry, column)}`);
  }

  #addInFlow(node: YAMLMap | YAMLSeq, entry: string, at = node.items.length): string {
    if (node.items.length === 0)
      return splice(this.#text, node.range![0] + 1, node.range![0] + 1, isMap(node) ? ` ${entry} ` : entry);
    if (at === 0)
      return splice(this.#text, this.#extent(node, 0, true).from, this.#extent(node, 0, true).from, `${entry}, `);
    const { end } = this.#extent(node, at - 1, true);
    return splice(this.#text, end, end, `, ${entry}`);
  }

  #removeInFlow(node: YAMLMap | YAMLSeq, index: number, from: number, end: number): string {
    if (index + 1 < node.items.length) return splice(this.#text, from, this.#extent(node, index + 1, true).from, '');
    if (index > 0) return splice(this.#text, this.#extent(node, index - 1, true).end, end, '');
    return splice(this.#text, node.range![0] + 1, node.range![1] - 1, '');
  }

  #extent(parent: YAMLMap | YAMLSeq, index: number, flow: boolean): { from: number; end: number } {
    const text = this.#text;
    if (isSeq(parent)) {
      const item = parent.items[index] as Node;
      const from = flow ? this.#withProps(item.range![0], parent.range![0]) : this.#dashOf(parent, index, flow);
      return { from, end: Math.max(endOf(text, item), from + 1) };
    }
    const pair = parent.items[index] as Pair<Node, Node | null>;
    const value = pair.value;
    const empty = !value?.range || (isScalar(value) && value.range[0] === value.range[1]);
    const colon = colonOf(text, pair.key);
    return {
      from: pair.key.range![0],
      end: empty ? Math.max(pair.key.range![1], flow && colon < 0 ? 0 : colon + 1) : endOf(text, value),
    };
  }

  #withProps(from: number, floor: number): number {
    const lead = /(?:[&!]\S*\s+)+$/.exec(this.#text.slice(floor + 1, from))?.[0] ?? '';
    return from - lead.length;
  }

  #dashOf(list: YAMLSeq, index: number, flow: boolean): number {
    const from = (list.items[index] as Node).range![0];
    if (flow) return this.#withProps(from, list.range![0]) - 1;
    const column = columnOf(this.#text, list.range![0]);
    for (let begin = lineStart(this.#text, from); begin >= 0; begin = lineStart(this.#text, begin - 1)) {
      const at = begin + column;
      if (this.#text[at] === '-' && /\s/.test(this.#text[at + 1] ?? '\n') && at <= from) return at;
      if (begin === 0) break;
    }
    return list.range![0];
  }

  #afterKey(map: YAMLMap, index: number): number {
    return colonOf(this.#text, map.items[index]!.key as Node) + 1;
  }

  #keyColumn(map: YAMLMap): number {
    return columnOf(this.#text, map.range![0]);
  }
}
