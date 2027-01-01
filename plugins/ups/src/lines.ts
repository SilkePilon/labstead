import type { Pipe } from '@labstead/sdk';

const decoder = new TextDecoder();

const joined = (left: Uint8Array, right: Uint8Array) => {
  const both = new Uint8Array(left.length + right.length);
  both.set(left);
  both.set(right, left.length);
  return both;
};

export async function* textLines(pipe: Pipe): AsyncGenerator<string> {
  let rest = new Uint8Array();
  for await (const chunk of pipe) {
    rest = joined(rest, chunk);
    for (let end = rest.indexOf(10); end >= 0; end = rest.indexOf(10)) {
      yield decoder.decode(rest.subarray(0, end)).replace(/\r$/, '');
      rest = rest.slice(end + 1);
    }
  }
}

export async function* countedLines(pipe: Pipe): AsyncGenerator<string> {
  let rest = new Uint8Array();
  for await (const chunk of pipe) {
    rest = joined(rest, chunk);
    while (rest.length >= 2) {
      const size = rest[0]! * 256 + rest[1]!;
      if (size === 0) return;
      if (rest.length < size + 2) break;
      yield decoder.decode(rest.subarray(2, size + 2)).trimEnd();
      rest = rest.slice(size + 2);
    }
  }
}
