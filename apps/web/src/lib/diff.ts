export type DiffLines = [path: string, ...lines: string[]];
const MOST_CELLS = 4_000_000;

function steps(a: string[], b: string[]): string[] {
  const width = b.length + 1;
  if (a.length * b.length > MOST_CELLS) return [...a.map((line) => `- ${line}`), ...b.map((line) => `+ ${line}`)];
  const long = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      long[i * width + j] =
        a[i] === b[j]
          ? long[(i + 1) * width + j + 1]! + 1
          : Math.max(long[(i + 1) * width + j]!, long[i * width + j + 1]!);
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push(`  ${a[i]}`);
      i++;
      j++;
    } else if (i < a.length && (j === b.length || long[(i + 1) * width + j]! >= long[i * width + j + 1]!))
      out.push(`- ${a[i++]}`);
    else out.push(`+ ${b[j++]}`);
  }
  return out;
}
const grouped = (lines: string[]) => {
  const out: string[] = [];
  let gone: string[] = [];
  let come: string[] = [];
  const flush = () => {
    out.push(...gone, ...come);
    gone = [];
    come = [];
  };
  for (const line of lines)
    if (line[0] === '-') gone.push(line);
    else if (line[0] === '+') come.push(line);
    else {
      flush();
      out.push(line);
    }
  flush();
  return out;
};

export function diffLines(before: string, after: string, around = 0): string[] {
  const cut = (text: string) => (text ? text.replace(/\n$/, '').split('\n') : []);
  const a = cut(before);
  const b = cut(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const lines = [
    ...a.slice(Math.max(0, start - around), start).map((line) => `  ${line}`),
    ...grouped(steps(a.slice(start, a.length - end), b.slice(start, b.length - end))),
    ...a.slice(a.length - end, a.length - end + around).map((line) => `  ${line}`),
  ];
  const near = (at: number) => {
    for (let i = Math.max(0, at - around); i <= Math.min(lines.length - 1, at + around); i++)
      if (lines[i]![0] !== ' ') return true;
    return false;
  };
  return lines.filter((line, i) => line[0] !== ' ' || near(i));
}
export const fileDiff = (file: { path: string; before: string; after: string }, around = 0): DiffLines => [
  file.path,
  ...diffLines(file.before, file.after, around),
];
