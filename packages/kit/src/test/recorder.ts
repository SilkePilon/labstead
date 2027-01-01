import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pickJson, RawJson, type Value } from '@labstead/sandbox';
import { HttpError } from '@labstead/sdk/runtime';
import { type Callbacks, isOwn, type Network, type StageCall } from '../stage/network.ts';
import { Chunks, describeCall, Reply } from './answers.ts';
import { writeAnswer } from './fixture.ts';
import type { Redactor } from './redact.ts';

const MOST_CHUNKS = 200;
const waiting = Symbol('waiting');
const silent = /^(yaml\.|hash$)/;

const textOf = (body: unknown): unknown => {
  if (!(body instanceof Uint8Array)) return body;
  const text = Buffer.from(body).toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(Buffer.from(body))) return body;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};
const different = (answers: unknown[]): unknown[] =>
  answers
    .filter((answer) => answer !== waiting)
    .map(writeAnswer)
    .filter((answer, index, all) => index === 0 || JSON.stringify(answer) !== JSON.stringify(all[index - 1]));
const plainJson = ({ text, pick }: RawJson): unknown => JSON.parse(pick ? pickJson(text, pick) : text);
const isStream = (value: unknown): value is AsyncIterable<unknown> =>
  typeof value === 'object' && value !== null && Symbol.asyncIterator in value;

const usefulHeaders = new Set([
  'content-type',
  'link',
  'x-total-count',
  'docker-experimental',
  'api-version',
  'location',
  'etag',
]);
const pickHeaders = (headers: Record<string, string>) =>
  Object.fromEntries(Object.entries(headers).filter(([name]) => usefulHeaders.has(name.toLowerCase())));

export class RecordingNetwork implements Network {
  readonly #network: Network;
  readonly #redactor: Redactor;
  readonly #calls = new Map<string, unknown[]>();

  constructor(network: Network, redactor: Redactor) {
    this.#network = network;
    this.#redactor = redactor;
  }

  get size(): number {
    return this.#calls.size;
  }

  async ask(call: StageCall, callbacks: Callbacks): Promise<Value> {
    if (isOwn(call.name) || silent.test(call.name)) return this.#network.ask(call, callbacks);
    const keep = this.#place(describeCall(call.name, call.args));
    try {
      const answer = await this.#network.ask(call, callbacks);
      if (call.name === 'http.fetch') return this.#fetched(answer as Record<string, unknown>, keep);
      if (isStream(answer)) return this.#follow(answer, (parts) => keep(new Chunks(parts))) as Value;
      keep(answer instanceof RawJson ? plainJson(answer) : answer);
      return answer;
    } catch (error) {
      if (error instanceof HttpError) keep(new Reply(error.status, error.text));
      throw error;
    }
  }

  async close(): Promise<void> {
    await this.#network.close();
  }

  async save(path: string, about: string): Promise<void> {
    const recorded = [...this.#calls]
      .map(([key, answers]) => [key, different(answers)] as const)
      .filter(([, answers]) => answers.length > 0);
    for (const [, answers] of recorded) for (const answer of answers) this.#redactor.learn(answer);
    const calls = Object.fromEntries(
      recorded.map(([key, answers]) => {
        const list = answers.map((answer) => this.#redactor.value(answer));
        return [this.#redactor.text(key), list.length === 1 ? list[0] : { $list: list }];
      }),
    );
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify({ about, calls }, null, 2)}\n`);
  }

  #place(key: string): (answer: unknown) => void {
    const answers = this.#calls.get(key) ?? [];
    this.#calls.set(key, answers);
    const index = answers.push(waiting) - 1;
    return (answer) => {
      answers[index] = answer;
    };
  }

  #fetched(answer: Record<string, unknown>, keep: (answer: unknown) => void): Value {
    const { status, headers, body } = answer as { status: number; headers: Record<string, string>; body: unknown };
    const put = (content: unknown) => keep(new Reply(status, content, pickHeaders(headers)));
    if (!isStream(body)) {
      put(textOf(body));
      return answer as Value;
    }
    return { ...answer, body: this.#follow(body, (parts) => put(new Chunks(parts))) } as Value;
  }

  async *#follow(source: AsyncIterable<unknown>, keep: (parts: Chunks['parts']) => void): AsyncGenerator<unknown> {
    const parts: Chunks['parts'] = [];
    try {
      for await (const part of source) {
        if (parts.length < MOST_CHUNKS) parts.push(part instanceof Uint8Array ? part.slice() : (part as string));
        yield part;
      }
    } finally {
      keep(parts);
    }
  }
}
