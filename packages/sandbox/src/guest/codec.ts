import { decode } from '../shared/codec.ts';
import type { Part } from '../shared/protocol.ts';

export interface Encoded {
  json: string;
  kinds: string;
  parts: unknown[];
}

interface Collector extends Encoded {
  adopt(iterable: AsyncIterable<unknown>): number;
}

const { parse, stringify } = JSON;
const AsyncIteratorBase = Object.getPrototypeOf(Object.getPrototypeOf(async function* () {}).prototype);
let mark = '';
let collector: Collector | undefined;

export function useMark(value: string): void {
  mark = value;
}

function attach(kind: string, part: unknown): unknown {
  const into = collector as Collector;
  const index = into.parts.length;
  into.parts[index] = part;
  into.kinds += kind;
  return { [mark]: index };
}

function define(target: object, toJson: (this: never) => unknown): void {
  Object.defineProperty(target, 'toJSON', { value: toJson, writable: true, configurable: true });
}

define(Uint8Array.prototype, function (this: Uint8Array) {
  return collector ? attach('b', this) : Object.assign({}, this);
});
define(ArrayBuffer.prototype, function (this: ArrayBuffer) {
  return collector ? attach('b', new Uint8Array(this)) : {};
});
define(AsyncIteratorBase, function (this: AsyncIterable<unknown>) {
  return collector ? attach('s', collector.adopt(this)) : {};
});

const isForeignStream = (value: unknown): value is AsyncIterable<unknown> =>
  typeof value === 'object' &&
  value !== null &&
  !('toJSON' in value) &&
  typeof (value as Partial<AsyncIterable<unknown>>)[Symbol.asyncIterator] === 'function';

export function encode(value: unknown, adopt: Collector['adopt']): Encoded {
  const outer = collector;
  const own: Collector = { json: 'null', kinds: '', parts: [], adopt };
  collector = own;
  try {
    own.json = stringify(isForeignStream(value) ? attach('s', adopt(value)) : value) ?? 'null';
  } finally {
    collector = outer;
  }
  return own;
}

export function resetCollector(): void {
  collector = undefined;
}

export function decodeParts(
  json: string,
  kinds: string,
  parts: unknown[],
  revive: (stream: number) => unknown,
): unknown {
  const typed: Part[] = [];
  for (let index = 0; index < kinds.length; index++) {
    const part = parts[index];
    if (kinds[index] === 'b') typed[index] = part as Uint8Array;
    else if (kinds[index] === 's') typed[index] = { stream: part as number };
    else typed[index] = { json: part as string };
  }
  return decode({ json, parts: typed }, mark, parse, (part) => {
    if (part instanceof Uint8Array) return part;
    return 'stream' in part ? revive(part.stream) : parse(part.json);
  });
}
