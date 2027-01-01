import type { LogLine } from '@labstead/sdk';

export type Level = NonNullable<LogLine['level']>;
export const levels: Level[] = ['debug', 'info', 'warn', 'error'];

const byName: Record<string, Level> = {};
const names: Record<Level, string> = {
  debug: 'trace trc debug dbg debu verbose vrb fine finer finest silly',
  info: 'info inf information informational notice log',
  warn: 'warn warning wrn warni',
  error: 'error err erro eror fatal ftl critical crit crt panic pnc alert emerg emergency severe exception',
};
for (const level of levels) for (const name of names[level].split(' ')) byName[name] = level;

const words = Object.keys(byName).join('|');
const pair = new RegExp(
  `(?:^|[\\s{,])"?(?:level|lvl|severity|loglevel|log\\.level|l)"?\\s*[=:]\\s*"?(${words}|[a-z])\\b`,
  'i',
);
const marked = new RegExp(`[[|(<](${words})(?::[^\\]|)>]*)?\\s*[\\]|)>]`, 'i');
const capital = new RegExp(`(?:^|[\\s:])(${words.toUpperCase()})(?=[\\s:!,\\]|-]|$)`);
const leading = new RegExp(`^(${words})\\b\\s*[:!\\]-]`, 'i');
const access = /"(?:GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS|CONNECT|PROPFIND|REPORT|MKCOL)?[^"]*" (\d{3}) /;
const thrown =
  /^(?:Traceback \(most recent call last\)|panic: |fatal error: |Uncaught |Unhandled |Exception in thread |(?:[\w$]+\.)*[A-Z]\w*(?:Error|Exception)\b(?::| \[|$))/;
const kube = /^([IWEF])\d{4} \d\d:\d\d:\d\d/;
const kubeLevels: Record<string, Level> = { I: 'info', W: 'warn', E: 'error', F: 'error' };
const letters: Record<string, Level> = { t: 'debug', d: 'debug', i: 'info', w: 'warn', e: 'error', f: 'error' };
const ofNumber = (value: number): Level =>
  value <= 7
    ? value <= 3
      ? 'error'
      : value === 4
        ? 'warn'
        : value === 7
          ? 'debug'
          : 'info'
    : value >= 50
      ? 'error'
      : value >= 40
        ? 'warn'
        : value >= 30
          ? 'info'
          : 'debug';

const named = (name: string): Level | undefined => byName[name.toLowerCase()] ?? letters[name.toLowerCase()];
export const levelOfValue = (value: unknown) =>
  typeof value === 'number'
    ? ofNumber(value)
    : typeof value === 'string'
      ? (named(value) ?? (/^\d+$/.test(value) ? ofNumber(Number(value)) : undefined))
      : undefined;

const HEAD = 160;
export const levelOfText = (text: string): Level | undefined => {
  const head = text.slice(0, HEAD);
  const priority = /^<(\d{1,3})>/.exec(head);
  if (priority) return ofNumber(Number(priority[1]) % 8);
  const letter = kube.exec(head);
  if (letter) return kubeLevels[letter[1]!];
  const given = pair.exec(text.length > 2000 ? text.slice(0, 2000) : text);
  if (given) return named(given[1]!);
  const request = access.exec(text);
  if (request) return Number(request[1]) >= 500 ? 'error' : 'info';
  const bracket = marked.exec(head);
  if (bracket) return named(bracket[1]!);
  if (thrown.test(head)) return 'error';
  const first = leading.exec(head);
  if (first) return named(first[1]!);
  const word = capital.exec(head);
  return word ? named(word[1]!) : undefined;
};
