import { decode } from '../shared/codec.ts';
import type { Part, Payload, WireError } from '../shared/protocol.ts';
import { RawJson } from '../types.ts';

const RISKY_KEY = /__proto__|\\u005f/i;

const isStream = (value: object): value is AsyncIterable<unknown> =>
  typeof (value as Partial<AsyncIterable<unknown>>)[Symbol.asyncIterator] === 'function';

const isPlain = (value: object) => typeof (value as { toJSON?: unknown }).toJSON !== 'function';

export type Publish = (iterable: AsyncIterable<unknown>) => number;

export function encodeValue(value: unknown, mark: string, publish: Publish): Payload {
  const parts: Part[] = [];
  const attach = (part: Part) => ({ [mark]: parts.push(part) - 1 });
  const replace = (item: unknown): unknown => {
    if (item === null || typeof item !== 'object') return item;
    if (item instanceof Uint8Array) return attach(item);
    if (item instanceof RawJson) return attach({ json: item.text, ...(item.pick ? { pick: item.pick } : {}) });
    if (isStream(item)) return attach({ stream: publish(item) });
    if (!isPlain(item)) return item;
    if (Array.isArray(item)) {
      const list = item.map(replace);
      return list.some((entry, index) => entry !== item[index]) ? list : item;
    }
    let copy: Record<string, unknown> | undefined;
    for (const [key, entry] of Object.entries(item)) {
      const next = replace(entry);
      if (next !== entry) (copy ??= { ...item })[key] = next;
    }
    return copy ?? item;
  };
  const json = JSON.stringify(replace(value)) ?? 'null';
  return { json, parts };
}

export function parseUntrusted(text: string): unknown {
  if (!RISKY_KEY.test(text)) return JSON.parse(text);
  return JSON.parse(text, (key, value) => (key === '__proto__' ? undefined : value));
}

export function decodeValue(payload: Payload, mark: string, read: (stream: number) => unknown): unknown {
  return decode(payload, mark, parseUntrusted, (part) => {
    if (part instanceof Uint8Array) return part;
    if ('stream' in part) return read(part.stream);
    throw new TypeError('A box cannot send raw JSON');
  });
}

export function toWire(error: unknown): WireError {
  if (!(error instanceof Error)) return { name: 'Error', message: String(error) };
  const { code, details } = error as { code?: unknown; details?: unknown };
  return {
    name: error.name,
    message: error.message,
    ...(typeof code === 'string' || typeof code === 'number' ? { code: `${code}` } : {}),
    ...(details === undefined ? {} : { details }),
  };
}

const text = (value: unknown, fallback: string) => (typeof value === 'string' ? value : fallback);

export function readWire(payload: Payload | undefined): WireError {
  const wire = (payload ? parseUntrusted(payload.json) : {}) as Partial<WireError> | null;
  return {
    name: text(wire?.name, 'Error'),
    message: text(wire?.message, 'Unknown error'),
    ...(typeof wire?.stack === 'string' ? { stack: wire.stack } : {}),
    ...(typeof wire?.code === 'string' ? { code: wire.code } : {}),
    ...(wire?.details === undefined ? {} : { details: wire.details }),
  };
}
