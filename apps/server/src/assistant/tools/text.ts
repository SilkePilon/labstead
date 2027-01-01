import { randomBytes } from 'node:crypto';

const ESC = String.fromCharCode(27);
const BELL = String.fromCharCode(7);
const escapes = new RegExp(`${ESC}(?:\\[[0-?]*[ -/]*[@-~]|\\][^${BELL}${ESC}]*(?:${BELL}|${ESC}\\\\)|[@-_])`, 'g');
const unseen = /(?!\n)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
export const clean = (text: string) =>
  text.replace(escapes, '').replace(/\t/g, ' ').replace(/\r\n?/g, '\n').replace(unseen, '');

const secrets: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[hidden]'],
  [/(\w+:\/\/[^\s/:@]*:)[^\s/@]+@/g, '$1[hidden]@'],
  [/\b(bearer|basic)\s+[\w.~+/=-]{8,}/gi, '$1 [hidden]'],
  [/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g, '[hidden]'],
  [/\b(?:sk|pk|rk|ghp|gho|ghs|ghu|glpat|xox[abprs]|github_pat|hf|npm|dckr_pat|AKIA|AIza)[-_]?[\w-]{16,}/g, '[hidden]'],
  [
    /((?:pass(?:word|wd|phrase)?|secret|token|api[-_ ]?key|apikey|access[-_]?key|private[-_]?key|credential|authorization|cookie|session[-_]?id)["']?\s*(?:[=:]|\bis\b)\s*["']?)(?!\[hidden\])[^\s"',;&]{4,}/gi,
    '$1[hidden]',
  ],
];
export const redact = (text: string) => secrets.reduce((all, [pattern, by]) => all.replace(pattern, by), text);

export const clip = (text: string, most: number) =>
  text.length <= most ? text : `${text.slice(0, most).trimEnd()}… (${text.length - most} characters cut off)`;
export const oneLine = (text: string, most = 200) => {
  const line = clean(text).replace(/\s+/g, ' ').trim();
  return line.length <= most ? line : `${line.slice(0, most - 1).trimEnd()}…`;
};

export const fence = (text: string) => {
  const mark = randomBytes(4).toString('hex');
  return `<data ${mark}>\n${text.replaceAll(mark, '')}\n</data ${mark}>`;
};
export const opened = (text: string) => text.replace(/^<data [0-9a-f]{8}>\n|\n<\/data [0-9a-f]{8}>$/g, '');

export const MOST_TEXT = 7000;
export const fit = (lines: string[], most = MOST_TEXT, tail = false) => {
  const kept: string[] = [];
  let size = 0;
  for (const line of tail ? [...lines].reverse() : lines) {
    if (size + line.length + 1 > most) break;
    kept.push(line);
    size += line.length + 1;
  }
  return { text: (tail ? kept.reverse() : kept).join('\n'), cut: lines.length - kept.length };
};
export const many = (count: number, one: string, more = `${one}s`) => `${count} ${count === 1 ? one : more}`;

const indent = (line: string) => line.length - line.trimStart().length;
export const replaceOnce = (text: string, find: string, replace: string): { text: string } | { count: number } => {
  const count = text.split(find).length - 1;
  if (count === 1) return { text: text.replace(find, () => replace) };
  const wanted = find.replace(/^\n+|\s+$/g, '').split('\n');
  const lines = text.split('\n');
  const places = lines.flatMap((_, at) =>
    wanted.every((line, i) => lines[at + i]?.trim() === line.trim()) ? [at] : [],
  );
  const [at] = places;
  if (count > 1 || places.length !== 1 || at === undefined) return { count: count || places.length };
  const shift = indent(lines[at]!) - indent(wanted[0]!);
  const moved = replace
    .replace(/^\n+|\s+$/g, '')
    .split('\n')
    .map((line) => (line.trim() ? ' '.repeat(Math.max(0, indent(line) + shift)) + line.trimStart() : line));
  return { text: [...lines.slice(0, at), ...moved, ...lines.slice(at + wanted.length)].join('\n') };
};
