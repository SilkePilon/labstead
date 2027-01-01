export interface Line {
  side: ' ' | '-' | '+';
  text: string;
}
interface Hunk {
  from: number;
  to: number;
  lines: string[];
}
export interface FileLines {
  path: string;
  created: boolean;
  removed: boolean;
  lines: Line[];
}

const MOST_CELLS = 4_000_000;

const split = (text: string) => text.split(/(?<=\n)/);

const matches = (a: string[], b: string[]): [number, number][] => {
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      table[i * width + j] =
        a[i] === b[j]
          ? table[(i + 1) * width + j + 1]! + 1
          : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) pairs.push([i++, j++]);
    else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) i++;
    else j++;
  }
  return pairs;
};

const hunksOf = (before: string[], after: string[]): Hunk[] => {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (end < before.length - start && end < after.length - start && before.at(-1 - end) === after.at(-1 - end)) end++;
  const a = before.slice(start, before.length - end);
  const b = after.slice(start, after.length - end);
  const same = a.length * b.length > MOST_CELLS ? [] : matches(a, b);
  const hunks: Hunk[] = [];
  let [i, j] = [0, 0];
  for (const [x, y] of [...same, [a.length, b.length] as [number, number]]) {
    if (x > i || y > j) hunks.push({ from: start + i, to: start + x, lines: b.slice(j, y) });
    [i, j] = [x + 1, y + 1];
  }
  return hunks;
};

export const linesOf = (before: string, after: string, around = 12): Line[] => {
  const old = split(before);
  const plain = (text: string) => text.replace(/\r?\n$/, '');
  const list: Line[] = [];
  let shown = 0;
  const hunks = hunksOf(old, split(after));
  hunks.forEach((hunk, index) => {
    for (let at = Math.max(shown, hunk.from - around); at < hunk.from; at++)
      list.push({ side: ' ', text: plain(old[at]!) });
    for (let at = hunk.from; at < hunk.to; at++) if (old[at]) list.push({ side: '-', text: plain(old[at]!) });
    for (const text of hunk.lines) if (text) list.push({ side: '+', text: plain(text) });
    const next = hunks[index + 1]?.from ?? old.length;
    shown = Math.min(next, hunk.to + 2);
    for (let at = hunk.to; at < shown; at++) if (old[at]) list.push({ side: ' ', text: plain(old[at]!) });
  });
  return list;
};

const isSame = (a: Hunk, b: Hunk) => a.from === b.from && a.to === b.to && a.lines.join('') === b.lines.join('');
const clash = (a: Hunk, b: Hunk) =>
  a.from === b.from
    ? a.to === b.to || a.from === a.to || b.from === b.to || a.to > b.from
    : a.from < b.to && b.from < a.to;

export const merge3 = (base: string, ours: string, theirs: string): string | null => {
  if (ours === base || ours === theirs) return theirs;
  if (theirs === base) return ours;
  const lines = split(base);
  const own = hunksOf(lines, split(ours));
  const other = hunksOf(lines, split(theirs)).filter((hunk) => !own.some((mine) => isSame(mine, hunk)));
  if (own.some((mine) => other.some((hunk) => clash(mine, hunk)))) return null;
  const result = [...lines];
  for (const { from, to, lines: put } of [...own, ...other].sort((a, b) => b.from - a.from || b.to - a.to))
    result.splice(from, to - from, ...put);
  return result.join('');
};

const unquoted = (path: string) => {
  if (!path.startsWith('"')) return path.replace(/\t$/, '');
  const inner = path.slice(1, path.lastIndexOf('"'));
  const bytes: number[] = [];
  for (let at = 0; at < inner.length; at++) {
    const octal = /^\\([0-7]{3})/.exec(inner.slice(at));
    if (octal) {
      bytes.push(Number.parseInt(octal[1]!, 8));
      at += 3;
    } else if (inner[at] === '\\') bytes.push((inner[++at] ?? '\\').charCodeAt(0));
    else bytes.push(...Buffer.from(inner[at]!));
  }
  return Buffer.from(bytes).toString('utf8');
};
const named = (line: string) => {
  const path = unquoted(line.slice(4));
  return path === '/dev/null' ? undefined : path.replace(/^[ab]\//, '');
};

export const readDiff = (text: string): FileLines[] => {
  const files: FileLines[] = [];
  let file: FileLines | undefined;
  let old: string | undefined;
  let [minus, plus] = [0, 0];
  for (const line of text.split('\n')) {
    if (file && (minus > 0 || plus > 0)) {
      const side = line[0] ?? ' ';
      if (side === '\\') continue;
      if (side !== '+') minus--;
      if (side !== '-') plus--;
      file.lines.push({ side: side === '+' || side === '-' ? side : ' ', text: line.slice(1).replace(/\r$/, '') });
      continue;
    }
    const range = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line);
    if (range) [minus, plus] = [Number(range[1] ?? 1), Number(range[2] ?? 1)];
    else if (line.startsWith('--- ')) old = named(line);
    else if (line.startsWith('+++ ')) {
      const path = named(line);
      file = { path: path ?? old ?? '', created: old === undefined, removed: path === undefined, lines: [] };
      files.push(file);
    }
  }
  return files;
};
