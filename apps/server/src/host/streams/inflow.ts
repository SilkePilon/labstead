import type { Readable } from 'node:stream';
import { asFault } from '../faults.ts';
import type { Allowance } from '../limits.ts';

export interface InflowOptions<T> {
  allowance: Allowance;
  where: string;
  change(chunk: Buffer): T[];
  last?(): T[];
  close(): void;
}

const DONE = { done: true, value: undefined } as const;

export const tight = (chunk: Uint8Array): Uint8Array =>
  chunk.byteLength === chunk.buffer.byteLength && !Buffer.isBuffer(chunk) ? chunk : new Uint8Array(chunk);

export class Inflow<T> implements AsyncIterableIterator<T> {
  #source: Readable;
  #options: InflowOptions<T>;
  #wake: (() => void) | undefined;
  #ready: T[] = [];
  #ended = false;
  #closed = false;
  #failure: unknown;

  constructor(source: Readable, options: InflowOptions<T>) {
    this.#source = source;
    this.#options = options;
    const { signal } = options.allowance;
    const stop = () => this.#finish(signal.reason);
    source
      .on('readable', () => this.#stir())
      .on('end', () => this.#finish())
      .on('error', (error) => this.#finish(asFault(error, options.where)))
      .on('close', () => {
        signal.removeEventListener('abort', stop);
        this.#finish();
      });
    signal.addEventListener('abort', stop, { once: true });
    if (source.destroyed || source.readableEnded) this.#finish(source.errored ?? undefined);
    if (signal.aborted) stop();
  }

  [Symbol.asyncIterator](): this {
    return this;
  }

  async next(): Promise<IteratorResult<T>> {
    for (;;) {
      if (this.#ready.length > 0) return { done: false, value: this.#ready.shift() as T };
      const chunk = this.#closed ? null : (this.#source.read() as Buffer | null);
      if (chunk !== null) {
        await this.#options.allowance.spend(chunk.byteLength);
        this.#ready = this.#options.change(chunk);
        continue;
      }
      if (this.#ended) {
        if (this.#closed || this.#failure !== undefined) return this.#last();
        this.#closed = true;
        this.#ready = this.#options.last?.() ?? [];
        continue;
      }
      await new Promise<void>((resolve) => {
        this.#wake = resolve;
      });
    }
  }

  return(): Promise<IteratorResult<T>> {
    this.#closed = true;
    this.#ready = [];
    this.#finish();
    this.#failure = undefined;
    return Promise.resolve(DONE);
  }

  #last(): IteratorResult<T> {
    const failure = this.#failure;
    this.#failure = undefined;
    this.#closed = true;
    if (failure !== undefined) throw failure;
    return DONE;
  }

  #stir(): void {
    const wake = this.#wake;
    this.#wake = undefined;
    wake?.();
  }

  #finish(failure?: unknown): void {
    if (this.#ended) return;
    this.#ended = true;
    this.#failure = failure;
    this.#options.close();
    this.#stir();
  }
}
