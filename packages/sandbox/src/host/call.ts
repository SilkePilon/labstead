import type { Reader } from '../shared/reader.ts';
import type { Source } from '../shared/source.ts';
import type { Json, Value } from '../types.ts';

const MAX_DELAY = 2 ** 31 - 1;

export class ActiveCall {
  readonly id: number;
  readonly scope: Json;
  readonly hosts = new Map<number, AbortController>();
  readonly sources = new Map<number, Source>();
  readonly readers = new Map<number, Reader>();
  readonly result: Promise<Value>;
  returned = false;
  resolve!: (value: Value) => void;
  reject!: (error: Error) => void;
  #timer: NodeJS.Timeout | undefined;
  #signal: AbortSignal | undefined;
  #onAbort: (() => void) | undefined;

  constructor(id: number, scope: Json) {
    this.id = id;
    this.scope = scope;
    this.result = new Promise((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
  }

  limit(timeoutMs: number, onTimeout: () => void, signal: AbortSignal | undefined, onAbort: () => void): void {
    if (Number.isFinite(timeoutMs)) this.#timer = setTimeout(onTimeout, Math.min(timeoutMs, MAX_DELAY));
    this.#signal = signal;
    this.#onAbort = onAbort;
    signal?.addEventListener('abort', onAbort, { once: true });
  }

  stopTimer(): void {
    clearTimeout(this.#timer);
  }

  release(reason: Error): void {
    this.stopTimer();
    if (this.#onAbort) this.#signal?.removeEventListener('abort', this.#onAbort);
    for (const controller of this.hosts.values()) controller.abort(reason);
    this.hosts.clear();
    for (const source of this.sources.values()) source.cancel();
    this.sources.clear();
    for (const reader of [...this.readers.values()]) reader.fail(reason);
  }
}
