import { type Document, isCollection, isMap, isScalar, isSeq, type Node, type ToStringOptions, visit } from 'yaml';

export interface Style {
  step: number;
  listsInside: boolean;
  singleQuotes: boolean | null;
}

export const lineStart = (text: string, at: number): number => text.lastIndexOf('\n', at - 1) + 1;
export const lineEnd = (text: string, at: number): number => {
  const end = text.indexOf('\n', at);
  return end < 0 ? text.length : end;
};
export const columnOf = (text: string, at: number): number => at - lineStart(text, at);

export function readStyle(text: string, documents: Document.Parsed[]): Style {
  let step: number | undefined;
  let listsInside: boolean | undefined;
  let singleQuotes: boolean | null = null;
  const look = (node: Node, column: number) => {
    if (!isCollection(node) || node.flow || !node.range) return;
    const inner = columnOf(text, node.range[0]);
    if (isSeq(node)) listsInside ??= inner > column;
    else if (inner > column) step ??= inner - column;
  };
  for (const document of documents) {
    visit(document, {
      Pair: (_key, pair) => {
        const key = pair.key as Node | null;
        if (key?.range && isCollection(pair.value)) look(pair.value, columnOf(text, key.range[0]));
      },
      Scalar: (_key, node) => {
        if (node.type === 'QUOTE_SINGLE') singleQuotes ??= true;
        if (node.type === 'QUOTE_DOUBLE') singleQuotes ??= false;
      },
    });
  }
  return { step: Math.min(Math.max(step ?? 2, 1), 9), listsInside: listsInside ?? true, singleQuotes };
}

export const writing = ({ step, listsInside, singleQuotes }: Style): ToStringOptions => ({
  indent: step,
  indentSeq: listsInside,
  lineWidth: 0,
  singleQuote: singleQuotes,
});

export function endOf(text: string, node: Node): number {
  if (isMap(node) && !node.flow && node.items.length > 0) {
    const last = node.items.at(-1)!;
    const value = last.value as Node | null;
    if (value?.range && !(isScalar(value) && value.range[0] === value.range[1])) return endOf(text, value);
    return colonOf(text, last.key as Node) + 1;
  }
  if (isSeq(node) && !node.flow && node.items.length > 0) {
    const last = node.items.at(-1) as Node;
    return Math.max(endOf(text, last), last.range![0]);
  }
  const end = node.range![1];
  return end > node.range![0] && text[end - 1] === '\n' ? end - 1 : end;
}

export const colonOf = (text: string, key: Node): number => text.indexOf(':', key.range![1]);
