import { HostError } from '@labstead/sdk/runtime';

const DONE = { done: true, value: undefined } as const;

export interface MailboxOptions {
  signal: AbortSignal;
  close(): void;
  full?(): void;
  empty?(): void;
}

const MOST = 256;
const TOO_MANY = 20_000;

export class Mailbox<T> implements AsyncIterableIterator<T> {
  #options: MailboxOptions;
  #letters: T[] = [];
  #readers: { resolve(step: IteratorResult<T>): void; reject(error: unknown): void }[] = [];
  #ended = false;
  #full = false;
  #failure: unknown;
  #stop: () => void;

  constructor(options: MailboxOptions) {
    this.#options = options;
    this.#stop = () => this.end(options.signal.reason);
    options.signal.addEventListener('abort', this.#stop, { once: true });
    if (options.signal.aborted) this.#stop();
  }

  [Symbol.asyncIterator](): this {
    return this;
  }

  put(letter: T): void {
    if (this.#ended) return;
    const reader = this.#readers.shift();
    if (reader) {
      reader.resolve({ done: false, value: letter });
      return;
    }
    this.#letters.push(letter);
    if (this.#letters.length > TOO_MANY) {
      this.end(new HostError('limit', 'The plugin reads too slowly'));
      return;
    }
    if (this.#letters.length < MOST || this.#full) return;
    this.#full = true;
    this.#options.full?.();
  }

  end(failure?: unknown): void {
    if (this.#ended) return;
    this.#ended = true;
    this.#options.signal.removeEventListener('abort', this.#stop);
    this.#options.close();
    const [first, ...others] = this.#readers.splice(0);
    if (first && failure !== undefined) first.reject(failure);
    else {
      first?.resolve(DONE);
      this.#failure = failure;
    }
    for (const reader of others) reader.resolve(DONE);
  }

  next(): Promise<IteratorResult<T>> {
    if (this.#letters.length > 0) {
      const value = this.#letters.shift() as T;
      if (this.#full && this.#letters.length === 0) {
        this.#full = false;
        this.#options.empty?.();
      }
      return Promise.resolve({ done: false, value });
    }
    if (!this.#ended) return new Promise((resolve, reject) => this.#readers.push({ resolve, reject }));
    const failure = this.#failure;
    this.#failure = undefined;
    return failure === undefined ? Promise.resolve(DONE) : Promise.reject(failure);
  }

  return(): Promise<IteratorResult<T>> {
    this.#letters = [];
    this.end();
    this.#failure = undefined;
    return Promise.resolve(DONE);
  }
}
