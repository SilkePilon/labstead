import { Duplex } from 'node:stream';
import { HostError } from '@labstead/sdk/runtime';
import type { RawData, WebSocket } from 'ws';

const DATA = 0;
const ERROR = 1;
const PORT_BYTES = 2;
const LARGEST_FRAME = 64 * 1024;
const PING_MS = 30_000;
const LINGER_MS = 30_000;
const CLOSE_MS = 2000;

const toBuffer = (data: RawData): Buffer => {
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.isBuffer(data) ? data : Buffer.from(data);
};

export class PodStream extends Duplex {
  readonly #socket: WebSocket;
  readonly #where: string;
  readonly #skip = [PORT_BYTES, PORT_BYTES];
  readonly #ping: NodeJS.Timeout;
  #answered = true;
  #trouble = '';
  #linger: NodeJS.Timeout | undefined;

  constructor(socket: WebSocket, where: string) {
    super({ allowHalfOpen: false });
    this.#socket = socket;
    this.#where = where;
    this.#ping = setInterval(() => this.#check(), PING_MS);
    this.#ping.unref();
    socket.on('message', (raw) => this.#take(toBuffer(raw)));
    socket.on('pong', () => {
      this.#answered = true;
    });
    socket.on('close', () => this.#finish());
    socket.resume();
  }

  override _read(): void {
    if (this.#socket.isPaused) this.#socket.resume();
  }

  override _write(chunk: Buffer, _encoding: string, done: (error?: Error | null) => void): void {
    const parts = Math.ceil(chunk.length / LARGEST_FRAME);
    if (parts === 0) done();
    for (let index = 0; index < parts; index++) {
      const part = chunk.subarray(index * LARGEST_FRAME, (index + 1) * LARGEST_FRAME);
      const last = index === parts - 1;
      this.#socket.send(Buffer.concat([Buffer.of(DATA), part]), (error) => {
        if (last) done(error ? this.#closed() : null);
      });
    }
  }

  override _final(done: () => void): void {
    this.#wait();
    done();
  }

  override _destroy(error: Error | null, done: (error: Error | null) => void): void {
    clearInterval(this.#ping);
    clearTimeout(this.#linger);
    this.#socket.close(1000);
    setTimeout(() => this.#socket.terminate(), CLOSE_MS).unref();
    done(error);
  }

  #take(data: Buffer): void {
    const channel = data[0];
    if (channel !== DATA && channel !== ERROR) return;
    const skipped = Math.min(this.#skip[channel]!, data.length - 1);
    this.#skip[channel]! -= skipped;
    const rest = data.subarray(1 + skipped);
    if (rest.length === 0) return;
    if (channel === ERROR) {
      this.#trouble += rest.toString();
      return;
    }
    if (this.#linger) this.#wait();
    if (!this.push(rest)) this.#socket.pause();
  }

  #wait(): void {
    clearTimeout(this.#linger);
    this.#linger = setTimeout(() => this.destroy(), LINGER_MS);
    this.#linger.unref();
  }

  #check(): void {
    if (this.#socket.isPaused) return;
    if (!this.#answered) {
      this.#socket.terminate();
      return;
    }
    this.#answered = false;
    this.#socket.ping();
  }

  #finish(): void {
    if (this.destroyed) return;
    if (this.#trouble) {
      this.#fail(this.#explain(), Date.now() + CLOSE_MS);
      return;
    }
    this.push(null);
    if (this.readableLength === 0) this.read(0);
  }

  #fail(error: HostError, until: number): void {
    if (this.readableLength === 0 || Date.now() > until) this.destroy(error);
    else setTimeout(() => this.#fail(error, until), 10);
  }

  #explain(): HostError {
    return /connection refused/i.test(this.#trouble)
      ? new HostError('refused', `${this.#where}: the connection is refused`)
      : this.#closed();
  }

  #closed(): HostError {
    return new HostError('connect', `${this.#where}: the connection was closed`);
  }
}
