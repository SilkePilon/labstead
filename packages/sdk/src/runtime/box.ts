import type { Signal } from '../lab.ts';

export interface BoxCall {
  signal: Signal;
  host(name: string, args?: unknown[], options?: { signal?: Signal }): Promise<unknown>;
}
export interface Controller {
  readonly signal: Signal;
  abort(reason?: unknown): void;
}
interface Decoder {
  decode(data?: Uint8Array, options?: { stream?: boolean }): string;
}
interface Encoder {
  encode(text: string): Uint8Array;
}
interface BoxGlobals {
  __call(): BoxCall;
  setTimeout(run: () => void, milliseconds: number): number;
  clearTimeout(timer: number): void;
  console: { log(...parts: unknown[]): void; error(...parts: unknown[]): void };
  TextDecoder: new () => Decoder;
  TextEncoder: new () => Encoder;
  AbortController: new () => Controller;
}

export const box = globalThis as unknown as BoxGlobals;

export const streamBase: object = Object.getPrototypeOf(Object.getPrototypeOf(async function* () {}).prototype);
