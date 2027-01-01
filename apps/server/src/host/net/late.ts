import { Duplex } from 'node:stream';

type Open = (signal: AbortSignal) => Promise<Duplex>;

export class LateSocket extends Duplex {
  readonly #ready: Promise<Duplex>;
  readonly #closing = new AbortController();
  #socket: Duplex | undefined;

  constructor(open: Open) {
    super({ allowHalfOpen: false });
    this.#ready = open(this.#closing.signal).then((socket) => this.#take(socket));
    this.#ready.catch((error: Error) => this.destroy(error));
  }

  override _read(): void {
    this.#socket?.resume();
  }
  override _write(chunk: Uint8Array, _encoding: string, done: (error?: Error | null) => void): void {
    this.#ready.then(
      (socket) => socket.write(chunk, done),
      () => {},
    );
  }
  override _final(done: () => void): void {
    this.#ready.then(
      (socket) => socket.end(done),
      () => {},
    );
  }
  override _destroy(error: Error | null, done: (error: Error | null) => void): void {
    this.#closing.abort();
    this.#socket?.destroy();
    done(error);
  }

  #take(socket: Duplex): Duplex {
    this.#socket = socket;
    if (this.destroyed) {
      socket.destroy();
      return socket;
    }
    return socket
      .on('data', (chunk: Buffer) => {
        if (!this.push(chunk)) socket.pause();
      })
      .on('end', () => this.push(null))
      .on('error', (error: Error) => this.destroy(error))
      .on('close', () => this.destroy());
  }
}
