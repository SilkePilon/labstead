import { HostError, type Pipe } from '@labstead/sdk';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const bytesOf = (text: string) => encoder.encode(text);
export const textOf = (bytes: Uint8Array) => decoder.decode(bytes);
export const fromBase64 = (text: string) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
export const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
export const xor = (left: Uint8Array, right: Uint8Array) => left.map((byte, at) => byte ^ right[at]!);

export function joined(...parts: Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

export function bigEndian(value: number, size: number): Uint8Array {
  return Uint8Array.from({ length: size }, (_, at) => Math.floor(value / 256 ** (size - 1 - at)) % 256);
}
export const littleEndian = (value: number, size: number) => bigEndian(value, size).reverse();
export const readLittle = (bytes: Uint8Array, at: number, size: number) =>
  Array.from({ length: size }, (_, place) => (bytes[at + place] ?? 0) * 256 ** place).reduce(
    (sum, one) => sum + one,
    0,
  );
export const readBig = (bytes: Uint8Array, at: number, size: number) =>
  Array.from({ length: size }, (_, place) => bytes[at + place] ?? 0).reduce((sum, one) => sum * 256 + one, 0);

export class Inlet {
  readonly #chunks: AsyncIterator<Uint8Array>;
  #rest: Uint8Array = new Uint8Array();

  constructor(pipe: Pipe) {
    this.#chunks = pipe[Symbol.asyncIterator]();
  }

  get isEmpty(): boolean {
    return this.#rest.length === 0;
  }

  async #more(): Promise<void> {
    const { value, done } = await this.#chunks.next();
    if (done) throw new HostError('answer', 'The server closed the connection');
    this.#rest = joined(this.#rest, value);
  }

  async take(size: number): Promise<Uint8Array> {
    while (this.#rest.length < size) await this.#more();
    const taken = this.#rest.slice(0, size);
    this.#rest = this.#rest.subarray(size);
    return taken;
  }

  async line(): Promise<string> {
    let end = this.#rest.indexOf(10);
    while (end < 0) {
      await this.#more();
      end = this.#rest.indexOf(10);
    }
    return textOf(await this.take(end + 1)).replace(/\r?\n$/, '');
  }
}
