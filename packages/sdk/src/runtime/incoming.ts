import type { Signal } from '../lab.ts';
import { box, type Controller, streamBase } from './box.ts';
import { restoreError } from './errors.ts';

export type Opened<T> = AsyncIterableIterator<T>;
const DONE = { done: true, value: undefined } as const;

export class Incoming<T> implements AsyncIterableIterator<T> {
  #open: (signal: Signal) => Promise<Opened<T>>;
  #controller: Controller = new box.AbortController();
  #opened: Promise<Opened<T>> | undefined;
  #ended = false;
  #reason: { error: unknown } | undefined;

  constructor(open: (signal: Signal) => Promise<Opened<T>>, signal?: Signal) {
    this.#open = open;
    signal?.addEventListener('abort', () => {
      if (this.#ended) return;
      this.#reason = { error: signal.reason };
      void this.return();
    });
  }

  [Symbol.asyncIterator](): this {
    return this;
  }

  async next(): Promise<IteratorResult<T>> {
    if (this.#ended) return this.#finish();
    try {
      this.#opened ??= this.#open(this.#controller.signal);
      const step = await (await this.#opened).next();
      if (!step.done) return step;
      this.#ended = true;
    } catch (error) {
      this.#ended = true;
      if (!this.#reason) throw restoreError(error);
    }
    return this.#finish();
  }

  return(): Promise<IteratorResult<T>> {
    if (!this.#ended) {
      this.#ended = true;
      this.#controller.abort();
      this.#opened?.then(
        (stream) => stream.return?.(),
        () => {},
      );
    }
    return Promise.resolve(DONE);
  }

  #finish(): IteratorResult<T> {
    const reason = this.#reason;
    this.#reason = undefined;
    if (reason) throw reason.error;
    return DONE;
  }
}

Object.setPrototypeOf(Incoming.prototype, streamBase);

export const arrived = <T>(stream: Opened<T>, signal?: Signal) =>
  new Incoming<T>(() => Promise.resolve(stream), signal);
