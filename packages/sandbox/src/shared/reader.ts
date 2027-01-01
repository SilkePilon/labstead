import type { StreamState } from './source.ts';

interface Waiter {
  resolve(step: IteratorResult<unknown>): void;
  reject(error: unknown): void;
}

export interface ReaderLink {
  pull(): void;
  cancel(): void;
  closed(): void;
}

const DONE: IteratorResult<unknown> = { done: true, value: undefined };
const AsyncIteratorBase = Object.getPrototypeOf(Object.getPrototypeOf(async function* () {}).prototype);

export class Reader implements AsyncIterableIterator<unknown> {
  #link: ReaderLink;
  #chunks: unknown[] = [];
  #at = 0;
  #waiting: Waiter[] = [];
  #pulling = false;
  #ended = false;
  #failure: { error: unknown } | undefined;

  constructor(link: ReaderLink) {
    this.#link = link;
  }

  [Symbol.asyncIterator](): this {
    return this;
  }

  next(): Promise<IteratorResult<unknown>> {
    if (this.#at < this.#chunks.length) return Promise.resolve({ done: false, value: this.#take() });
    if (this.#ended) return this.#finish();
    return new Promise((resolve, reject) => {
      this.#waiting.push({ resolve, reject });
      this.#ask();
    });
  }

  return(): Promise<IteratorResult<unknown>> {
    if (!this.#ended) {
      this.#end();
      this.#link.cancel();
    }
    this.#chunks = [];
    this.#failure = undefined;
    return Promise.resolve(DONE);
  }

  receive(state: StreamState, content: unknown): void {
    if (this.#ended) return;
    if (state === 'more') {
      if (!this.#pulling) return;
      this.#pulling = false;
      this.#chunks = content as unknown[];
      this.#at = 0;
      while (this.#waiting.length > 0 && this.#at < this.#chunks.length) {
        this.#waiting.shift()?.resolve({ done: false, value: this.#take() });
      }
      if (this.#waiting.length > 0) this.#ask();
      return;
    }
    if (state === 'failed') this.#failure = { error: content };
    this.#end();
  }

  fail(error: unknown): void {
    if (this.#ended) return;
    this.#chunks = [];
    this.#at = 0;
    this.#failure = { error };
    this.#end();
    this.#link.cancel();
  }

  #take(): unknown {
    const chunk = this.#chunks[this.#at];
    this.#chunks[this.#at++] = undefined;
    return chunk;
  }

  #ask(): void {
    if (this.#pulling) return;
    this.#pulling = true;
    this.#link.pull();
  }

  #end(): void {
    this.#ended = true;
    const waiting = this.#waiting;
    this.#waiting = [];
    for (const waiter of waiting) this.#finish().then(waiter.resolve, waiter.reject);
    this.#link.closed();
  }

  #finish(): Promise<IteratorResult<unknown>> {
    const failure = this.#failure;
    this.#failure = undefined;
    return failure ? Promise.reject(failure.error) : Promise.resolve(DONE);
  }
}

Object.setPrototypeOf(Reader.prototype, AsyncIteratorBase);
