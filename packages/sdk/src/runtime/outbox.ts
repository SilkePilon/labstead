import { streamBase } from './box.ts';
import { HostError } from './errors.ts';

interface Waiting<T> {
  value: T;
  taken(): void;
  failed(error: unknown): void;
}

const DONE = { done: true, value: undefined } as const;
const closed = () => new HostError('stopped', 'The connection is closed');

export class Outbox<T> implements AsyncIterableIterator<T> {
  #waiting: Waiting<T>[] = [];
  #reader: ((step: IteratorResult<T>) => void) | undefined;
  #ended = false;

  [Symbol.asyncIterator](): this {
    return this;
  }

  send(value: T): Promise<void> {
    if (this.#ended) return Promise.reject(closed());
    if (this.#reader) {
      this.#reader({ done: false, value });
      this.#reader = undefined;
      return Promise.resolve();
    }
    return new Promise((taken, failed) => {
      this.#waiting.push({ value, taken, failed });
    });
  }

  end(): void {
    this.#ended = true;
    this.#reader?.(DONE);
    this.#reader = undefined;
  }

  next(): Promise<IteratorResult<T>> {
    const first = this.#waiting.shift();
    if (first) {
      first.taken();
      return Promise.resolve({ done: false, value: first.value });
    }
    if (this.#ended) return Promise.resolve(DONE);
    return new Promise((resolve) => {
      this.#reader = resolve;
    });
  }

  return(): Promise<IteratorResult<T>> {
    this.end();
    for (const { failed } of this.#waiting.splice(0)) failed(closed());
    return Promise.resolve(DONE);
  }
}

Object.setPrototypeOf(Outbox.prototype, streamBase);
