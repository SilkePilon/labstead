import type { Shell } from '@labstead/sdk';

type Part = string | Uint8Array | { cols: number; rows: number };

export class Channel implements AsyncIterableIterator<Part> {
  #parts: Part[] = [];
  #waiting: ((step: IteratorResult<Part>) => void) | undefined;
  #ended = false;

  [Symbol.asyncIterator](): this {
    return this;
  }
  push(part: Part): void {
    if (this.#ended) return;
    if (this.#waiting) {
      this.#waiting({ done: false, value: part });
      this.#waiting = undefined;
    } else this.#parts.push(part);
  }
  end(): void {
    this.#ended = true;
    this.#waiting?.({ done: true, value: undefined });
    this.#waiting = undefined;
  }
  next(): Promise<IteratorResult<Part>> {
    const part = this.#parts.shift();
    if (part !== undefined) return Promise.resolve({ done: false, value: part });
    if (this.#ended) return Promise.resolve({ done: true, value: undefined });
    return new Promise((resolve) => {
      this.#waiting = resolve;
    });
  }
  return(): Promise<IteratorResult<Part>> {
    this.end();
    return Promise.resolve({ done: true, value: undefined });
  }
}

export const asShell = (output: AsyncIterable<Uint8Array>, input: Channel, close: () => void): Shell => ({
  [Symbol.asyncIterator]: () => output[Symbol.asyncIterator](),
  send: async (data) => input.push(data),
  end: async () => input.end(),
  resize: async (cols, rows) => input.push({ cols, rows }),
  close() {
    input.end();
    close();
  },
});
