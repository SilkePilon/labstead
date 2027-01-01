import type { Line } from './parse.ts';

export type Severity = 'low' | 'medium' | 'high' | 'critical';
export interface Signals {
  breaking: string[];
  fixes: string[];
  severity?: Severity;
  oneway?: string;
  data: boolean;
  rights: boolean;
  settings: { name: string; text: string; change: 'removed' | 'renamed' | 'changed' }[];
}

const levels: Severity[] = ['low', 'medium', 'high', 'critical'];
export const worst = (list: readonly (Severity | undefined)[]) => levels.findLast((level) => list.includes(level));
export const severityOf = (text: string): Severity | undefined => {
  const match =
    /\b(critical|high|moderate|medium|low)\b[*_]*(?=\s*(?:severity|,\s*\d|\)))/i.exec(text) ??
    /\bseverity\b\W{0,5}(critical|high|moderate|medium|low)\b/i.exec(text);
  const found = match?.[1]?.toLowerCase();
  return found === 'moderate' ? 'medium' : (found as Severity | undefined);
};

const ids = /\b(CVE-\d{4}-\d{4,7}|GHSA(?:-[23456789cfghjmpqrvwx]{4}){3})\b/gi;
const hole =
  /\b(vulnerabilit(y|ies)|security (fix|issue|release|patch|update)|xss|csrf|ssrf|rce|remote code execution|sql injection|path traversal|directory traversal|privilege escalation|auth(entication|orization)? bypass|denial of service|information disclosure)\b/i;
const noHole = /\bno (known )?(vulnerabilit|security)|vulnerability scan|security (scanner|policy|headers?|docs)/i;
const back =
  /\b(can ?not|can['’]t|not possible to|no way to|unable to|impossible to|won['’]t be able to|never)\b[^.]{0,40}\b(downgrade|roll(ed)? ?back|revert|go back|undone|undo)\b|\bdowngrad\w*\b[^.]{0,30}\b(not (be )?(supported|possible|recommended)|unsupported|impossible|will break|is broken)|\b(irreversible|one[- ]way (migration|upgrade|process|change))\b|\bnot (reversible|downgradable)\b/i;
const moved =
  /\b(database|schema|data|library|index(es)?)\b[^.]{0,40}\b(migrat\w+|convert\w+|upgrad\w+|rebuil[dt])|\bmigrat\w+\b[^.]{0,30}\b(database|schema|library db|data)\b/i;
const saved = /\b(back ?up|backup)\b/i;
const rights =
  /\b(rbac|cluster ?roles?|new permissions?|required permissions?|requires? (additional|new|extra) (permission|privilege|capabilit)|runs? as (non-?root|a non|user)|no longer runs? as root|security ?context)\b/i;
const gone = /\b(remov\w+|no longer|dropp?\w*|delet\w+|obsolete|ignored|unsupported)\b/i;
const renamed = /\b(renam\w+|replac\w+|moved to|instead|migrat\w+ to|split)\b/i;
const changed = /\b(deprecat\w+|default\w*|now requires?|must be|changed|rejected|required)\b/i;
const variable = /(?<![\w./-])([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)(?![\w(])/g;

export const readSignals = (lines: readonly Line[], bodies: readonly string[] = []): Signals => {
  const fixes = new Set<string>();
  const sentences: string[] = [];
  const settings = new Map<string, Signals['settings'][number]>();
  let unnamed = 0;
  let severities: (Severity | undefined)[] = [];
  let data = false;
  for (const { raw, text, topic } of lines) {
    const found = [...raw.matchAll(ids)].map(([id]) => id.toUpperCase());
    for (const id of found) fixes.add(id);
    const safe = (topic === 'security' || hole.test(raw)) && !noHole.test(raw) && topic !== 'skip';
    if (found.length || safe) severities = [...severities, severityOf(raw)];
    if (
      !found.length &&
      topic !== 'skip' &&
      hole.test(raw) &&
      !noHole.test(raw) &&
      (topic === 'security' || /\b(fix|patch|mitigat|prevent)/i.test(raw))
    )
      unnamed++;
    if (back.test(raw)) sentences.push(text);
    data ||= moved.test(raw) && (topic === 'breaking' || topic === 'upgrade' || saved.test(raw));
    if (topic === 'skip' || topic === 'fix') continue;
    for (const [, name] of raw.matchAll(variable)) {
      const change = gone.test(raw)
        ? 'removed'
        : renamed.test(raw)
          ? 'renamed'
          : changed.test(raw) || topic === 'breaking'
            ? 'changed'
            : undefined;
      if (change && !settings.has(name!)) settings.set(name!, { name: name!, text, change });
    }
  }
  for (const body of bodies) {
    for (const [id] of body.matchAll(ids)) fixes.add(id.toUpperCase());
    for (const sentence of body.split(/(?<=[.!?])\s+|\n/))
      if (sentence.length < 400 && back.test(sentence)) sentences.push(sentence.trim());
  }
  const names = [...fixes];
  const severity = worst(severities);
  return {
    breaking: lines.filter(({ topic }) => topic === 'breaking').map(({ text }) => text),
    fixes: names.length ? names : Array.from({ length: unnamed }, () => ''),
    ...(severity && { severity }),
    ...(sentences[0] && { oneway: sentences[0] }),
    data,
    rights: lines.some(({ raw, topic }) => (topic === 'breaking' || topic === 'upgrade') && rights.test(raw)),
    settings: [...settings.values()],
  };
};
