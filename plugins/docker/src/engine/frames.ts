import { join } from './bytes.ts';

export interface Frame {
  error: boolean;
  data: Uint8Array;
}

const HEAD = 8;

export async function* readFrames(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<Frame> {
  let rest: Uint8Array = new Uint8Array(0);
  for await (const chunk of chunks) {
    rest = rest.byteLength === 0 ? chunk : join([rest, chunk]);
    let at = 0;
    while (rest.byteLength - at >= HEAD) {
      const size = rest[at + 4]! * 2 ** 24 + (rest[at + 5]! << 16) + (rest[at + 6]! << 8) + rest[at + 7]!;
      if (rest.byteLength - at - HEAD < size) break;
      const from = at + HEAD;
      yield { error: rest[at] === 2, data: rest.subarray(from, from + size) };
      at = from + size;
    }
    rest = rest.subarray(at);
  }
}

export async function* rawFrames(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<Frame> {
  for await (const data of chunks) yield { error: false, data };
}

export async function* frameLines(frames: AsyncIterable<Frame>): AsyncGenerator<{ error: boolean; text: string }> {
  const sides = [false, true].map((error) => ({ error, decoder: new TextDecoder(), rest: '' }));
  for await (const { error, data } of frames) {
    const side = sides[error ? 1 : 0]!;
    const lines = (side.rest + side.decoder.decode(data, { stream: true })).split('\n');
    side.rest = lines.pop()!;
    for (const text of lines) yield { error, text };
  }
  for (const { error, rest } of sides) if (rest) yield { error, text: rest };
}
