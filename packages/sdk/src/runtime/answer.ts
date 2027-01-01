import type { Answer, Signal } from '../lab.ts';
import { box } from './box.ts';
import { HostError } from './errors.ts';
import { arrived, type Opened } from './incoming.ts';

export interface RawAnswer {
  status: number;
  ok: boolean;
  url: string;
  headers: Record<string, string>;
  body: Uint8Array | Opened<Uint8Array>;
}

const LARGEST = 50 * 2 ** 20;

function join(chunks: Uint8Array[], size: number): Uint8Array {
  if (chunks.length === 1) return chunks[0]!;
  const whole = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    whole.set(chunk, at);
    at += chunk.byteLength;
  }
  return whole;
}

async function collect(stream: AsyncIterable<Uint8Array>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.byteLength;
    if (size > LARGEST) throw new HostError('large');
    chunks.push(chunk);
  }
  return join(chunks, size);
}

async function* once(bytes: Uint8Array): AsyncGenerator<Uint8Array> {
  if (bytes.byteLength > 0) yield bytes;
}

export async function* splitLines(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const decoder = new box.TextDecoder();
  const clean = (line: string) => (line.endsWith('\r') ? line.slice(0, -1) : line);
  let rest = '';
  for await (const chunk of chunks) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n');
    rest = lines.pop()!;
    for (const line of lines) yield clean(line);
  }
  rest += decoder.decode();
  if (rest) yield clean(rest);
}

export function createAnswer({ body, ...head }: RawAnswer, signal?: Signal): Answer {
  let used = false;
  const open = (): AsyncIterable<Uint8Array> => {
    if (used) throw new HostError('input', 'The answer was already read');
    used = true;
    return body instanceof Uint8Array ? once(body) : arrived(body, signal);
  };
  const text = async () => new box.TextDecoder().decode(await collect(open()));
  return {
    ...head,
    text,
    json: async () => JSON.parse(await text()),
    bytes: async () => collect(open()),
    lines: () => splitLines(open()),
    chunks: open,
  };
}
