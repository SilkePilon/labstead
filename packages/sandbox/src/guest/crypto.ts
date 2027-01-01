import { raw } from './raw.ts';

const ALGORITHMS = ['md5', 'sha1', 'sha256', 'sha512'];
const ENCODINGS = ['hex', 'base64', 'base64url', 'bytes'];
const MAX_RANDOM = 65536;
const encoder = new TextEncoder();

const toBytes = (data: string | Uint8Array): Uint8Array => {
  if (typeof data === 'string') return encoder.encode(data);
  if (data instanceof Uint8Array) return data;
  throw new TypeError('Expected a string or a Uint8Array');
};

function check(algorithm: string, encoding: string): void {
  if (!ALGORITHMS.includes(algorithm)) throw new TypeError(`Unknown algorithm: ${algorithm}`);
  if (!ENCODINGS.includes(encoding)) throw new TypeError(`Unknown encoding: ${encoding}`);
}

function getRandomValues<T extends ArrayBufferView>(target: T): T {
  if (!ArrayBuffer.isView(target)) throw new TypeError('Expected a typed array');
  if (target.byteLength > MAX_RANDOM) throw new RangeError(`At most ${MAX_RANDOM} random bytes per call`);
  new Uint8Array(target.buffer, target.byteOffset, target.byteLength).set(raw.random(target.byteLength));
  return target;
}

function randomUUID(): string {
  const bytes = raw.random(16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function hash(algorithm: string, data: string | Uint8Array, encoding = 'hex'): string | Uint8Array {
  check(algorithm, encoding);
  return raw.digest(algorithm, encoding, toBytes(data));
}

function hmac(algorithm: string, key: string | Uint8Array, data: string | Uint8Array, encoding = 'hex') {
  check(algorithm, encoding);
  return raw.digest(algorithm, encoding, toBytes(data), toBytes(key));
}

export const crypto = { getRandomValues, randomUUID, hash, hmac };

export function seedRandom(): void {
  const seed = new Uint32Array(raw.random(16).buffer);
  let a = seed[0]!;
  let b = seed[1]!;
  let c = seed[2]!;
  let d = seed[3]!;
  const step = () => {
    const sum = (a + b + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = ((c << 21) | (c >>> 11)) + sum;
    return sum >>> 0;
  };
  for (let round = 0; round < 12; round++) step();
  Math.random = () => ((step() >>> 5) * 67108864 + (step() >>> 6)) / 9007199254740992;
}
