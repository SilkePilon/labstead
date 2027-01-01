import type { Pair } from './pairs.ts';

const zones = 'UTC|GMT|WES?T|CES?T|EES?T|BST|MSK|IST|JST|[ECMP][SD]T|AE[SD]T';
const stamp = `\\d{4}[-/]\\d\\d[-/]\\d\\d[T ]\\d\\d:\\d\\d:\\d\\d(?:[.,]\\d+)?(?:\\s?(?:Z\\b|[+-]\\d\\d:?\\d\\d)|\\s(?:${zones})(?=\\s))?`;
const level =
  'trace|debug|verbose|info|information|informational|notice|note|log|system|warn|warning|error|fatal|critical|severe|panic|alert|emergency|emerg|crit|trc|dbg|vrb|inf|wrn|err|erro|ftl|pnc';
const code = 'go|py|m?js|ts|rs|java|kt|rb|php|cc|cpp|c|cs|ex|scala|lua';

export interface Head {
  rest: string;
  source?: string;
  quiet: Pair[];
  runner?: string;
  note?: string;
}
type Peel = [pattern: RegExp, keep?: (head: Head, found: RegExpExecArray) => unknown, late?: boolean];

const named =
  (group = 1) =>
  (head: Head, found: RegExpExecArray) => {
    const name = found[group]?.trim();
    if (!name || head.source) return !name;
    if ((name.match(/\d/g)?.length ?? 0) > 2) return false;
    head.source = name;
  };
const quiet = (name: string) => (head: Head, found: RegExpExecArray) => {
  if (found[1]) head.quiet.push([name, found[1]]);
};

const peels: Peel[] = [
  [/^<\d{1,3}>\d?\s?/],
  [/^\d{1,3}\|([\w.-]+)\s*\|\s?/, (head, [, name]) => void (head.runner = name!)],
  [/^\[([\w.-]+)\]\s+(?=(?:time|ts|level|t)=|\{)/, named()],
  [/^[IWEF]\d{4} [\d:.]+\s+\d+\s+(\S+?:\d+)\]\s?/, quiet('file')],
  [new RegExp(`^\\[${stamp}\\s+(?:${level})\\s+([\\w:.]+)\\]\\s*`, 'i'), named()],
  [/^\[Nest\] \d+\s+- \d\d?\/\d\d?\/\d{4}, \d\d?:\d\d:\d\d(?: [AP]M)?\s+/],
  [/^\([NWCI]\) /],
  [new RegExp(`^[[(]?${stamp}[\\])]?`)],
  [/^\[\w{3} \w{3}\s+\d\d? [\d:.]+ \d{4}\]/],
  [/^[A-Z][a-z]{2}\s{1,2}\d{1,2} \d\d:\d\d:\d\d (?:[\w.-]+ )?([\w./-]+)(?:\[\d+\])?:\s/, named()],
  [/^\d+:[A-Z] \d\d [A-Z][a-z]{2} \d{4} [\d:.]+ [*#.-] /],
  [new RegExp(`^\\[\\d\\d:\\d\\d:\\d\\d(?:[.,]\\d+)? (?:${level})\\]`, 'i')],
  [/^\[?\d\d:\d\d:\d\d(?:[.,]\d+)?\]?(?=\s|$|\[)/],
  [/^\d\d?:\d\d[AP]M /],
  [/^\d{10}(?:\.\d+)?: /],
  [new RegExp(`^\\|\\s*(?:${level})\\s*\\|([^|]*)\\|`, 'i'), named(), true],
  [new RegExp(`^- ([\\w.]+) - (?=(?:${level})\\b)`, 'i'), named(), true],
  [/^\[\d+(?:\/T?\d+)?\](?:\s|$|:)/],
  [/^\d+#\d+: (?:\*\d+ )?/, undefined, true],
  [/^\d+ --- \[[^\]]*\]/, undefined, true],
  [new RegExp(`^\\d+(?=\\s+\\[(?:${level})\\])`, 'i'), undefined, true],
  [/^\((?:#?\d+|[\w .-]*(?:Thread|Worker)[\w .-]*)\):?/i, undefined, true],
  [new RegExp(`^((?:\\.{3})?[\\w@./-]+\\.(?:${code}):\\d+)(?::[\\w.*()]+)?[\\]:]?\\s+`), quiet('file')],
  [/^(DETAIL|HINT|CONTEXT|STATEMENT|QUERY):\s+/, (head, [, word]) => void (head.note = word!), true],
  [new RegExp(`^[[|(<](?:${level})(?::[\\w-]+)?\\s*[\\]|)>]`, 'i')],
  [/^\[[IWEDFT]\]\s/],
  [new RegExp(`^(?:${level.toUpperCase()})(?=\\s|:|\\||$)[:|]?`)],
  [new RegExp(`^(?:${level})(?:\\t|:\\s)`, 'i'), undefined, true],
  [new RegExp(`^(?:${level}):\\s`)],
  [new RegExp(`^(?:[\\w.-]*/)*([\\w.-]+): (?:${level}): `), named()],
  [/^\[([A-Za-z][\w.:/ -]{0,60})\]:?(?=\s|$)/, named(), true],
  [/^([A-Za-z_$][\w$]*(?:(?:\.|::)[\w$-]+)+)(?:\s{2,}|\s*:\s|\s+-\s|\t)/, named(), true],
  [/^([A-Z][a-z\d]+(?:[A-Z][\w]*)+)(?:: | - )/, named(), true],
];

export function peel(text: string): Head {
  const head: Head = { rest: text, quiet: [] };
  let peeled = false;
  for (let round = 0; round < 12; round++) {
    const before = head.rest;
    for (const [pattern, keep, late] of peels) {
      if (late && !peeled) continue;
      const found = pattern.exec(head.rest);
      if (!found || keep?.(head, found) === false) continue;
      peeled = true;
      head.rest = head.rest.slice(found[0].length).trimStart();
    }
    if (peeled) head.rest = head.rest.replace(/^(?:[|:;]|-(?=\s))\s*/, '');
    if (head.rest === before) break;
  }
  if (head.runner) head.source ??= head.runner;
  return head;
}
