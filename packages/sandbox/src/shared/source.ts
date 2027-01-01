export type StreamState = 'more' | 'done' | 'failed';
export type Deliver = (state: StreamState, content: unknown) => void;

const WINDOW_CHUNKS = 64;
const WINDOW_WEIGHT = 256 * 1024;
const PLAIN_WEIGHT = 100;

const weigh = (chunk: unknown) =>
  typeof chunk === 'string' ? chunk.length : chunk instanceof Uint8Array ? chunk.byteLength : PLAIN_WEIGHT;

export class Source {
  #iterator: AsyncIterator<unknown>;
  #deliver: Deliver;
  #later: (flush: () => void) => void;
  #chunks: unknown[] = [];
  #weight = 0;
  #wanted = false;
  #scheduled = false;
  #reading = false;
  #ended = false;
  #closed = false;
  #failure: { error: unknown } | undefined;

  constructor(iterable: AsyncIterable<unknown>, deliver: Deliver, later: (flush: () => void) => void) {
    this.#iterator = iterable[Symbol.asyncIterator]();
    this.#deliver = deliver;
    this.#later = later;
  }

  pull(): void {
    if (this.#closed) return;
    this.#wanted = true;
    this.#offer();
    void this.#read();
  }

  cancel(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#chunks = [];
    if (this.#ended) return;
    try {
      Promise.resolve(this.#iterator.return?.()).catch(() => {});
    } catch {}
  }

  async #read(): Promise<void> {
    if (this.#reading) return;
    this.#reading = true;
    try {
      while (!this.#closed && !this.#ended && this.#chunks.length < WINDOW_CHUNKS && this.#weight < WINDOW_WEIGHT) {
        const step = await this.#iterator.next();
        if (this.#closed) return;
        if (step.done) this.#ended = true;
        else {
          this.#chunks.push(step.value);
          this.#weight += weigh(step.value);
        }
        this.#offer();
      }
    } catch (error) {
      this.#ended = true;
      this.#failure = { error };
      this.#offer();
    } finally {
      this.#reading = false;
    }
  }

  #offer(): void {
    if (!this.#wanted || this.#scheduled || (this.#chunks.length === 0 && !this.#ended)) return;
    this.#scheduled = true;
    this.#later(() => this.#flush());
  }

  #flush(): void {
    this.#scheduled = false;
    if (this.#closed) return;
    const chunks = this.#chunks;
    this.#wanted = false;
    this.#chunks = [];
    this.#weight = 0;
    if (chunks.length > 0) this.#deliver('more', chunks);
    if (!this.#ended) {
      void this.#read();
      return;
    }
    this.#closed = true;
    if (this.#failure) this.#deliver('failed', this.#failure.error);
    else this.#deliver('done', null);
  }
}
