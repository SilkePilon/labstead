import type { AnyLab } from '../api/client.ts';
import type { Raw } from '../api/objects.ts';

const LENGTHS = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258,
];
const LENGTH_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCES = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145,
  8193, 12289, 16385, 24577,
];
const DISTANCE_BITS = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
];
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
const LARGEST = 24 * 2 ** 20;
const PAUSE = 128 * 1024;

interface Tree {
  counts: Uint16Array;
  symbols: Uint16Array;
}
function makeTree(lengths: ArrayLike<number>): Tree {
  const counts = new Uint16Array(16);
  for (let index = 0; index < lengths.length; index++) counts[lengths[index]!]!++;
  counts[0] = 0;
  const offsets = new Uint16Array(16);
  for (let size = 1; size < 15; size++) offsets[size + 1] = offsets[size]! + counts[size]!;
  const symbols = new Uint16Array(lengths.length);
  for (let index = 0; index < lengths.length; index++) if (lengths[index]) symbols[offsets[lengths[index]!]!++] = index;
  return { counts, symbols };
}

const fixedLengths = Array.from({ length: 288 }, (_, index) =>
  index < 144 ? 8 : index < 256 ? 9 : index < 280 ? 7 : 8,
);
const broken = () => new Error('The packed data is damaged');

class Inflater {
  #input: Uint8Array;
  #at: number;
  #buffer = 0;
  #held = 0;
  #output: Uint8Array;
  size = 0;

  constructor(input: Uint8Array, at: number) {
    this.#input = input;
    this.#at = at;
    this.#output = new Uint8Array(Math.max(4096, input.byteLength * 5));
  }

  get result(): Uint8Array {
    return this.#output.subarray(0, this.size);
  }

  #bits(count: number): number {
    while (this.#held < count) {
      if (this.#at >= this.#input.byteLength) throw broken();
      this.#buffer |= this.#input[this.#at++]! << this.#held;
      this.#held += 8;
    }
    const value = this.#buffer & ((1 << count) - 1);
    this.#buffer >>>= count;
    this.#held -= count;
    return value;
  }

  #symbol({ counts, symbols }: Tree): number {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let size = 1; size < 16; size++) {
      code |= this.#bits(1);
      const count = counts[size]!;
      if (code - count < first) return symbols[index + (code - first)]!;
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw broken();
  }

  #room(more: number): void {
    if (this.size + more <= this.#output.byteLength) return;
    if (this.size + more > LARGEST) throw new Error('The packed data is too large');
    const larger = new Uint8Array(Math.min(LARGEST, this.#output.byteLength * 2 + more));
    larger.set(this.result);
    this.#output = larger;
  }

  #trees(): [Tree, Tree] {
    const literals = this.#bits(5) + 257;
    const distances = this.#bits(5) + 1;
    const codes = this.#bits(4) + 4;
    const sizes = new Uint8Array(19);
    for (let index = 0; index < codes; index++) sizes[ORDER[index]!] = this.#bits(3);
    const tree = makeTree(sizes);
    const lengths = new Uint8Array(literals + distances);
    for (let index = 0; index < lengths.length; ) {
      const symbol = this.#symbol(tree);
      if (symbol < 16) {
        lengths[index++] = symbol;
        continue;
      }
      const value = symbol === 16 ? lengths[index - 1]! : 0;
      const times = symbol === 16 ? 3 + this.#bits(2) : symbol === 17 ? 3 + this.#bits(3) : 11 + this.#bits(7);
      lengths.fill(value, index, index + times);
      index += times;
    }
    return [makeTree(lengths.subarray(0, literals)), makeTree(lengths.subarray(literals))];
  }

  async run(pause: () => Promise<void>, most = Number.POSITIVE_INFINITY): Promise<Uint8Array> {
    let last = false;
    let rest = PAUSE;
    while (!last) {
      last = this.#bits(1) === 1;
      const type = this.#bits(2);
      if (type === 0) {
        this.#buffer = 0;
        this.#held = 0;
        const size = this.#input[this.#at]! | (this.#input[this.#at + 1]! << 8);
        this.#at += 4;
        this.#room(size);
        this.#output.set(this.#input.subarray(this.#at, this.#at + size), this.size);
        this.#at += size;
        this.size += size;
        continue;
      }
      if (type === 3) throw broken();
      const [literals, distances] =
        type === 1 ? [makeTree(fixedLengths), makeTree(new Array(30).fill(5))] : this.#trees();
      for (;;) {
        const symbol = this.#symbol(literals);
        if (symbol === 256) break;
        this.#room(258);
        if (symbol < 256) this.#output[this.size++] = symbol;
        else {
          const length = LENGTHS[symbol - 257]! + this.#bits(LENGTH_BITS[symbol - 257]!);
          const code = this.#symbol(distances);
          const distance = DISTANCES[code]! + this.#bits(DISTANCE_BITS[code]!);
          for (let count = 0; count < length; count++) this.#output[this.size] = this.#output[this.size++ - distance]!;
        }
        if (this.size >= most) return this.result;
        if (this.size > rest) {
          rest = this.size + PAUSE;
          await pause();
        }
      }
    }
    return this.result;
  }
}

function afterHeader(bytes: Uint8Array): number {
  const flags = bytes[3]!;
  let at = 10;
  if (flags & 4) at += 2 + bytes[at]! + (bytes[at + 1]! << 8);
  for (const flag of [8, 16]) if (flags & flag) while (bytes[at++] !== 0);
  return flags & 2 ? at + 2 : at;
}

export async function gunzip(bytes: Uint8Array, pause: () => Promise<void>, most?: number): Promise<Uint8Array> {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  return new Inflater(bytes, afterHeader(bytes)).run(pause, most);
}

const bytesOf = (encoded: string) => Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));

export async function gunzipStart(lab: Pick<AnyLab, 'sleep'>, encoded: string, most: number): Promise<string> {
  const bytes = bytesOf(encoded.slice(0, encoded.length - (encoded.length % 4)));
  if (bytes[0] !== 0x1f) return new TextDecoder().decode(bytes.subarray(0, most));
  const inflater = new Inflater(bytes, afterHeader(bytes));
  const start = await inflater.run(() => lab.sleep(0), most).catch(() => inflater.result);
  return new TextDecoder().decode(start);
}

export async function unpackJson(lab: Pick<AnyLab, 'sleep'>, encoded: string): Promise<Raw> {
  return JSON.parse(new TextDecoder().decode(await gunzip(bytesOf(encoded), () => lab.sleep(0))));
}
