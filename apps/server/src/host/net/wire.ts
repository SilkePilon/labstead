import { Duplex } from 'node:stream';
import { HostError } from '@labstead/sdk/runtime';

type Protect = (socket: Duplex) => Promise<Duplex>;

export class Wire extends Duplex {
  #socket: Duplex;
  readonly #protect: Protect;
  #over = false;
  #secure = false;

  constructor(socket: Duplex, protect: Protect) {
    super({ allowHalfOpen: true });
    this.#socket = socket;
    this.#protect = protect;
    this.#listen();
  }

  async secure(): Promise<void> {
    try {
      if (this.#secure) throw new HostError('input', 'The connection is encrypted already');
      if (this.readableLength > 0) throw new HostError('answer', 'The server sent data before the encryption began');
      this.#secure = true;
      const plain = this.#socket;
      for (const event of ['data', 'end', 'error', 'close']) plain.removeAllListeners(event);
      plain.pause();
      plain.on('error', () => {});
      this.#socket = await this.#protect(plain);
      if (this.destroyed) this.#socket.destroy();
      else this.#listen();
    } catch (error) {
      this.destroy(error as Error);
      throw error;
    }
  }

  override _read(): void {
    this.#socket.resume();
  }
  override _write(chunk: Uint8Array, _encoding: string, done: (error?: Error | null) => void): void {
    this.#socket.write(chunk, done);
  }
  override _final(done: () => void): void {
    this.#socket.end(done);
  }
  override _destroy(error: Error | null, done: (error: Error | null) => void): void {
    this.#socket.destroy();
    done(error);
  }

  #finish(): void {
    if (this.#over) return;
    this.#over = true;
    this.push(null);
  }
  #listen(): void {
    const socket = this.#socket;
    socket
      .on('data', (chunk: Buffer) => {
        if (!this.push(chunk)) socket.pause();
      })
      .on('end', () => this.#finish())
      .on('error', (error: Error) => this.destroy(error))
      .on('close', () => this.#finish());
  }
}
