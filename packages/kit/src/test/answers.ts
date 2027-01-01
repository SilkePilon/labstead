import { createHash, createHmac, pbkdf2Sync } from 'node:crypto';
import type { Value } from '@labstead/sandbox';
import type { HashOptions } from '@labstead/sdk';
import { type FaultCode, HostError, HttpError, isFault } from '@labstead/sdk/runtime';
import { parse, stringify } from 'yaml';
import { answerOwn, type Callbacks, isOwn, type Network, type StageCall } from '../stage/network.ts';

export interface Sent {
  call: string;
  method?: string;
  path?: string;
  query?: Record<string, unknown>;
  headers?: Record<string, string>;
  body?: unknown;
  typed?: unknown[];
  input?: AsyncIterable<unknown>;
  args: unknown[];
}
export class Reply {
  readonly status: number;
  readonly body: unknown;
  readonly headers: Record<string, string>;

  constructor(status: number, body: unknown, headers: Record<string, string> = {}) {
    this.status = status;
    this.body = body;
    this.headers = headers;
  }
}
export const reply = (status: number, body: unknown = '', headers?: Record<string, string>) =>
  new Reply(status, body, headers);
export const fault = (code: FaultCode) => new HostError(code);
export const chunks = (...parts: (string | Uint8Array | object)[]) => new Chunks(parts);
export class Chunks {
  readonly parts: (string | Uint8Array | object)[];

  constructor(parts: (string | Uint8Array | object)[]) {
    this.parts = parts;
  }
}
type TalkAnswer = (part: string) => unknown[] | Promise<unknown[]>;
export class Talk {
  readonly answer: TalkAnswer;
  readonly greeting: unknown[];

  constructor(answer: TalkAnswer, greeting: unknown[]) {
    this.answer = answer;
    this.greeting = greeting;
  }
}
export const talk = (answer: TalkAnswer, { greeting = [] }: { greeting?: unknown[] } = {}) =>
  new Talk(answer, greeting);
export const series = (...answers: unknown[]) => new Series(answers);
export class Series {
  readonly answers: unknown[];

  constructor(answers: unknown[]) {
    this.answers = answers;
  }
}

export type AnswerMaker = (sent: Sent) => unknown;
export type Answers = Record<string, unknown>;

interface RequestPart {
  method?: string;
  query?: Record<string, unknown>;
  headers?: Record<string, string>;
  json?: unknown;
  form?: unknown;
  body?: unknown;
}

const sorted = (pairs: [string, string][]) =>
  pairs
    .sort(([a, x], [b, y]) => (a === b ? x.localeCompare(y) : a.localeCompare(b)))
    .map(([key, value]) => `${key}=${value}`)
    .join('&');

export function requestKey(path: string, { method = 'GET', query = {} }: RequestPart = {}): string {
  const [plain = '', search = ''] = path.split('?');
  const pairs = [...new URLSearchParams(search)];
  for (const [key, value] of Object.entries(query)) {
    for (const one of Array.isArray(value) ? value : [value])
      if (one !== undefined && one !== null) pairs.push([key, String(one)]);
  }
  const text = sorted(pairs);
  return `${method.toUpperCase()} ${plain}${text === '' ? '' : `?${text}`}`;
}

export function describeCall(name: string, args: unknown[]): string {
  if (name.startsWith('http.')) return requestKey(String(args[0]), args[1] as RequestPart);
  const words = args.filter((arg) => typeof arg === 'string' || Array.isArray(arg)).flat();
  return [name, ...words].join(' ').trim();
}

const asBytes = (body: unknown) =>
  body instanceof Uint8Array ? body : new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body));

const isStream = (arg: unknown): arg is AsyncIterable<unknown> =>
  typeof arg === 'object' && arg !== null && Symbol.asyncIterator in arg;

async function take(input: AsyncIterable<unknown>, typed: unknown[]): Promise<void> {
  for await (const part of input) typed.push(part);
}

const asText = (part: unknown) => (part instanceof Uint8Array ? new TextDecoder().decode(part) : String(part));

function converse({ answer, greeting }: Talk, { input, typed = [] }: Sent, raw: boolean) {
  const shaped = (part: unknown) => (raw ? asBytes(part) : part);
  const ready = greeting.map(shaped);
  let state: { ended: boolean; fault?: unknown } = { ended: !input };
  let wake = () => {};
  const listen = async () => {
    for await (const part of input!) {
      typed.push(part);
      for (const reply of await answer(asText(part))) ready.push(shaped(reply));
      wake();
    }
  };
  if (input)
    void listen()
      .then(
        () => ({ ended: true }),
        (fault: unknown) => ({ ended: true, fault }),
      )
      .then((end) => {
        state = end;
        wake();
      });
  return (async function* () {
    for (;;) {
      if (ready.length) yield ready.shift();
      else if (state.fault) throw state.fault;
      else if (state.ended) return;
      else
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
    }
  })();
}

async function* stream(parts: Chunks['parts'], raw: boolean) {
  for (const part of parts) yield raw ? asBytes(part) : part;
}

const helpers: Record<string, (...args: never[]) => unknown> = {
  'yaml.parse': (text: string) => parse(text),
  'yaml.write': (value: unknown) => stringify(value),
  hash: (kind: string, text: string | Uint8Array, { key, as = 'hex', salt, rounds }: HashOptions) =>
    rounds === undefined
      ? (key === undefined ? createHash(kind) : createHmac(kind, key)).update(text).digest(as)
      : pbkdf2Sync(text, salt ?? '', rounds, createHash(kind).digest().length, kind).toString(as),
};

export class PlayedNetwork implements Network {
  readonly sent: Sent[] = [];
  readonly #answers = new Map<string, unknown[]>();
  #broken: HostError | Reply | undefined;
  #helpers: Record<string, (...args: never[]) => unknown>;

  constructor(answers: Answers, more: Record<string, (...args: never[]) => unknown> = {}) {
    for (const [key, value] of Object.entries(answers)) this.set(key, value);
    this.#helpers = { ...helpers, ...more };
  }

  set(key: string, value: unknown): void {
    const values = value instanceof Series ? [...value.answers] : [value];
    const space = key.indexOf(' ');
    const method = key.slice(0, space);
    this.#answers.set(/^[A-Z]+$/.test(method) ? requestKey(key.slice(space + 1), { method }) : key, values);
  }

  break(how: FaultCode | HostError | Reply | undefined): void {
    this.#broken = isFault(how) ? new HostError(how) : how;
  }

  async ask(call: StageCall, callbacks: Callbacks): Promise<Value> {
    if (isOwn(call.name)) return answerOwn(call, callbacks);
    const help = this.#helpers[call.name];
    if (help) return (await help(...(call.args as never[]))) as Value;
    const sent = this.#note(call);
    const answer = await this.#find(call, sent);
    const raw = /^(tcp|http\.upgrade|ssh\.shell)$/.test(call.name);
    if (answer instanceof Talk) return converse(answer, sent, raw);
    if (sent.input) void take(sent.input, sent.typed!).catch(() => {});
    return this.#finish(call, answer);
  }

  close(): void {}

  async #find(call: StageCall, sent: Sent): Promise<unknown> {
    if (this.#broken instanceof HostError) throw this.#broken;
    if (this.#broken) return this.#broken;
    const key = describeCall(call.name, call.args);
    const answers = this.#answers.get(key) ?? this.#answers.get(key.split('?')[0]!);
    if (!answers) {
      const near = [...this.#answers.keys()].join('\n  ');
      throw new HostError(
        'missing',
        `There is no recorded answer for\n  ${key}\nThere are answers for\n  ${near || 'nothing'}`,
      );
    }
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    const made = typeof answer === 'function' ? await (answer as AnswerMaker)(sent) : answer;
    if (made instanceof Error) throw made;
    return made;
  }

  #note({ name, args }: StageCall): Sent {
    const sent: Sent = {
      call: name,
      args: args.filter((arg) => !isStream(arg)),
    };
    const input = args.find(isStream);
    if (input) Object.assign(sent, { typed: [], input });
    if (name.startsWith('http.')) {
      const { method = 'GET', query, headers, json, form, body } = (args[1] ?? {}) as RequestPart;
      const content = json ?? form ?? body;
      Object.assign(sent, { method, path: args[0], ...(query ? { query } : {}), ...(headers ? { headers } : {}) });
      if (content !== undefined) sent.body = content;
    }
    this.sent.push(sent);
    return sent;
  }

  #finish({ name, args }: StageCall, answer: unknown): Value {
    if (answer instanceof Chunks && name !== 'http.fetch') {
      return stream(answer.parts, /^(tcp|http\.upgrade|ssh\.shell)$/.test(name));
    }
    if (!name.startsWith('http.')) return answer as Value;
    const { status, body, headers } = answer instanceof Reply ? answer : new Reply(200, answer);
    const ok = status >= 200 && status < 300;
    if (name === 'http.fetch') {
      const content = body instanceof Chunks ? stream(body.parts, true) : asBytes(body);
      const lower = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
      return { status, ok, url: String(args[0]), headers: lower, body: content } as Value;
    }
    const allowed = ((args[1] as { ok?: number[] } | undefined)?.ok ?? []).includes(status);
    if (!ok && !allowed) throw new HttpError(status, undefined, typeof body === 'string' ? body : JSON.stringify(body));
    return body as Value;
  }
}
