export type Pair = [name: string, value: string];

const first = /^([A-Za-z_@][\w.@/-]*)=(?:"((?:[^"\\]|\\.)*)"|('(?:[^'\\]|\\.)*')|(\S*))/;
const gap = /^[\s,]+/;
const escapes: Record<string, string> = { n: '\n', t: '\t', r: '' };
export const unquote = (text: string) => text.replace(/\\(.)/g, (_, letter: string) => escapes[letter] ?? letter);

function readFrom(text: string): { pairs: Pair[]; quoted: boolean } | undefined {
  const pairs: Pair[] = [];
  let rest = text.trim();
  let quoted = false;
  while (rest) {
    const found = first.exec(rest);
    if (!found) return undefined;
    const [all, name, double, single, bare] = found;
    if (double !== undefined || single !== undefined) quoted = true;
    pairs.push([name!, double !== undefined ? unquote(double) : (single?.slice(1, -1) ?? bare!.replace(/,$/, ''))]);
    rest = rest.slice(all.length);
    if (rest && !gap.test(rest)) return undefined;
    rest = rest.replace(gap, '');
  }
  return pairs.length ? { pairs, quoted } : undefined;
}

const start = /(?:^|\s)[A-Za-z_@][\w.@/-]*=/g;
const MOST_STARTS = 60;
export function splitPairs(text: string): { text: string; pairs: Pair[] } {
  let tries = 0;
  for (const { index } of text.matchAll(start)) {
    if (++tries > MOST_STARTS) break;
    const found = readFrom(text.slice(index));
    if (found && (index === 0 || found.pairs.length > 1 || found.quoted))
      return { text: text.slice(0, index).trim(), pairs: found.pairs };
  }
  return { text, pairs: [] };
}
