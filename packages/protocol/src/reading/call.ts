import type { Pair } from './pairs.ts';

export interface Call {
  verb: string;
  path: string;
  code?: number;
  ms?: number;
}
const verbs = 'GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|CONNECT|PROPFIND|REPORT';
const access = new RegExp(`"(${verbs}) (\\S+)(?: HTTP/[\\d.]+)?"\\s+(\\d{3})\\b(.*)$`);
const plain = new RegExp(`(?:^|[\\s|\\]])(${verbs})\\s+(/\\S*)\\s+(?:HTTP/[\\d.]+\\s+)?(\\d{3})\\b(.*)$`);
const router = new RegExp(`\\b(${verbs}) (/\\S*) for \\S+, (\\d{3}) (.*)$`);
const took = /\b(\d+(?:\.\d+)?)\s?(ns|µs|μs|us|ms|s)\b/;
const factor: Record<string, number> = { ns: 1e-6, µs: 0.001, μs: 0.001, us: 0.001, ms: 1, s: 1000 };
const round = (ms: number) => Math.round(ms * 10) / 10;

const msOf = (text: string) => {
  const found = took.exec(text);
  return found ? round(Number(found[1]) * factor[found[2]!]!) : undefined;
};
export function callOf(text: string): Call | undefined {
  if (text.length > 2000 || text.includes('\n')) return undefined;
  const found = access.exec(text) ?? plain.exec(text) ?? router.exec(text);
  if (!found) return undefined;
  const [, verb, path, code, rest = ''] = found;
  const ms = msOf(rest) ?? msOf(text.slice(0, found.index));
  return { verb: verb!, path: path!, code: Number(code), ...(ms !== undefined && { ms }) };
}

const isVerb = new RegExp(`^(?:${verbs})$`);
const verbNames = /(?:^|[._])(?:http_?)?(?:request_?)?method$/i;
const pathNames = /(?:^|[._])(?:request_?)?(?:path|uri|url|target)$/i;
const codeNames = /(?:^|[._])(?:http_?)?(?:downstream|response|origin)?_?(?:status(?:_?code)?|code)$/i;
const tookNames = /^(?:duration|latency|elapsed|took|response_?time|request_?time)(?:_?(ms|s|ns|us))?$/i;

const spanOf = (name: string, value: string): number | undefined => {
  const unit = tookNames.exec(name);
  if (!unit || !value) return undefined;
  const number = Number(value);
  if (Number.isNaN(number)) return msOf(value);
  if (unit[1]) return round(number * factor[unit[1].toLowerCase()]!);
  if (/time$/i.test(name)) return round(number);
  return Number.isInteger(number) && number > 50_000 ? round(number / 1e6) : round(number * 1000);
};
export function callOfPairs(pairs: Pair[]): Call | undefined {
  const find = (names: RegExp, fits: (value: string) => boolean) =>
    pairs.find(([name, value]) => names.test(name) && fits(value));
  const verb = find(verbNames, (value) => isVerb.test(value));
  const path = verb && find(pathNames, (value) => /^(?:\/|https?:\/\/)/.test(value));
  if (!verb || !path) return undefined;
  const code = find(codeNames, (value) => /^[1-5]\d\d$/.test(value));
  const time = pairs.find(([name, value]) => spanOf(name, value) !== undefined);
  for (const used of [verb, path, code, time]) if (used) pairs.splice(pairs.indexOf(used), 1);
  const ms = time && spanOf(...time);
  return {
    ...{ verb: verb[1], path: path[1].replace(/^https?:\/\/[^/]+(?=\/)/, '') },
    ...(code && { code: Number(code[1]) }),
    ...(ms !== undefined && { ms }),
  };
}
