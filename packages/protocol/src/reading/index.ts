import { type Call, callOf, callOfPairs } from './call.ts';
import { isRole, pairsOf, parseFields, take } from './fields.ts';
import { peel } from './head.ts';
import { type Pair, splitPairs, unquote } from './pairs.ts';
import { maskOf } from './pattern.ts';

export { baseOf, shortNames } from './join.ts';
export type { Call, Pair };
export { callOf, maskOf };

export interface Reading {
  message: string;
  error?: string;
  rest?: string;
  source?: string;
  note?: string;
  call?: Call;
  pairs: Pair[];
  quiet: Pair[];
}

const quietNames =
  /^(?:caller|file|line|lineno|func|funcname|function|filename|pathname|logging-call-at|code\.\w+|log\.origin.*|pid|ppid|process|tid|thread|thread_?name|threadname|hostname|host\.name|ctx|id|v|stream|time_ms|uname|handler|size|bytes|span_?id|trace_?id|trace_?flags|referr?er|http_referer|user_?agent|http_user_agent|remote_?addr(?:ess)?|client_?ip|request_?id|req_?id|.*[._](?:start_time|deadline|user_?agent|remote_?address|remote_?port|headers\..*|host|proto|protocol))$/i;
const generic =
  /^(?:incoming |http |handled )?(?:request|access)(?: (?:completed|handled|finished))?$|^(?:completed|handled) request$/i;
const thrown = /^(?:[\w$]+[.:])*[A-Z]\w*(?:Error|Exception|Exit|Interrupt|Warning)\b(?::| \[|$)/;
const isTraceHead = (text: string) => /^Traceback \(most recent call last\)/.test(text);
export const isThrown = (text: string) => thrown.test(text);
export const isContinued = (text: string) =>
  /^(?:\s+\S|\|\s+[├└│]|Caused by: |\.{3} \d+ more|[)}\]]+[;,]?$)/.test(text);

const place = /^[\w./@-]+\.(?:go|py|m?js|ts|rs|java|kt|rb|php|cc|cpp|cs|ex|scala)(?::\d+)+$/;
const isQuiet = ([name, value]: Pair) => quietNames.test(name) || place.test(value);
const isFull = ([, value]: Pair) => value !== '' && value !== 'null' && value !== 'undefined' && value !== '[]';
const dropOnce = (text: string | undefined) => text?.trim() || undefined;

function fromPairs(all: Pair[], given: string, source: string | undefined, quiet: Pair[]): Reading {
  const pairs = all.filter(isFull);
  const own = take(pairs, 'message');
  const stack = take(pairs, 'stack', (value) => value.includes('\n') || value.length > 80);
  const error = take(pairs, 'error', (value) => !/^(?:false|true|0|nil|none)$/i.test(value));
  const from = source ?? take(pairs, 'source');
  const left = pairs.filter(([name]) => !isRole('time', name) && !isRole('level', name));
  const call = callOfPairs(left);
  const [first = '', ...more] = (own ?? '').split('\n');
  const message = [given, first].filter(Boolean).join(': ');
  const rest = [...more, ...(stack ? [stack] : [])].join('\n');
  return {
    ...{ message: call && generic.test(message) ? '' : message },
    ...(error && error !== message && { error }),
    ...(rest && { rest }),
    ...(from && { source: from }),
    ...(call && { call }),
    pairs: left.filter((pair) => !isQuiet(pair)),
    quiet: [...quiet, ...left.filter(isQuiet)],
  };
}

const client = /^(.*?), (client: .*)$/;
export function readLine(text: string): Reading {
  const cut = text.indexOf('\n');
  const line = cut < 0 ? text : text.slice(0, cut);
  const below = cut < 0 ? '' : text.slice(cut + 1);
  const whole = parseFields(text.trim());
  if (whole) return fromPairs(pairsOf(whole), '', undefined, []);

  const head = peel(line);
  const body = head.rest;
  const inner = parseFields(body);
  const withRest = (one: Reading): Reading => {
    const rest = [one.rest, below].filter(Boolean).join('\n');
    return { ...one, ...(rest && { rest }), ...(head.note && { note: head.note }) };
  };
  if (inner) return withRest(fromPairs(pairsOf(inner), '', head.source, head.quiet));

  const at = body.search(/[\t ]\{"/);
  const tail = at > 0 ? parseFields(body.slice(at).trim()) : undefined;
  if (tail) {
    const words = body.slice(0, at).split('\t').filter(Boolean);
    return withRest(fromPairs(pairsOf(tail), words.at(-1)!.trim(), head.source, head.quiet));
  }

  const call = callOf(body);
  if (call)
    return withRest({ message: '', call, pairs: [], quiet: head.quiet, ...(head.source && { source: head.source }) });

  const nginx = client.exec(body);
  if (nginx) {
    const pairs = nginx[2]!.split(/, (?=\w+: )/).map((part): Pair => {
      const colon = part.indexOf(': ');
      return [part.slice(0, colon), part.slice(colon + 2).replace(/^"|"$/g, '')];
    });
    return withRest({ message: nginx[1]!, pairs, quiet: head.quiet });
  }

  const { text: message, pairs } = splitPairs(body);
  if (pairs.length) {
    const words = /^"((?:[^"\\]|\\.)*)"$/.exec(message);
    return withRest(fromPairs(pairs, words ? unquote(words[1]!) : message, head.source, head.quiet));
  }
  const plain = dropOnce(body.replace(/ \+\d+ms$/, '')) ?? line.trim();
  const words = /^"((?:[^"\\]|\\.)*)"$/.exec(plain);
  return withRest({
    ...{ message: words ? unquote(words[1]!) : plain, pairs: [], quiet: head.quiet },
    ...(head.source && { source: head.source }),
  });
}

export function addLine(one: Reading, text: string): Reading {
  const rest = [one.rest, text].filter(Boolean).join('\n');
  const bare = text.trim();
  if (isTraceHead(one.message) && isThrown(bare)) return { ...one, message: bare, rest };
  return { ...one, rest };
}
export const isOpenTrace = (one: Reading) => isTraceHead(one.message);

export const patternOf = ({ message, error = '', call, pairs }: Reading): string =>
  call
    ? `${call.verb} ${maskOf(call.path)} ${call.code ?? ''}`
    : maskOf(`${message} ${error}`) || pairs.map(([name]) => name).join(' ');
