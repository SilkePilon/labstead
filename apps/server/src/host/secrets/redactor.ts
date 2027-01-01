import { markSecret } from '@labstead/sdk/runtime';
import { inJson, inPath } from './vault.ts';

interface Hidden {
  find: Buffer;
  put: Buffer;
}

const SHORTEST = 8;

function formsOf(value: string): string[] {
  const once = inJson(value);
  const encoded = encodeURIComponent(value);
  return [...new Set([value, once, inJson(once), encoded, encoded.replaceAll('%20', '+'), inPath(value)])];
}

export class Redactor {
  #hidden: Hidden[];

  constructor(secrets: Record<string, string>) {
    this.#hidden = Object.entries(secrets)
      .filter(([, value]) => value.length >= SHORTEST)
      .flatMap(([name, value]) =>
        formsOf(value).map((form) => ({ find: Buffer.from(form), put: Buffer.from(markSecret(name)) })),
      )
      .sort((one, other) => other.find.length - one.find.length);
  }

  text(text: string): string {
    let clean = text;
    for (const { find, put } of this.#hidden) clean = clean.replaceAll(find.toString(), put.toString());
    return clean;
  }

  bytes(data: Buffer): Buffer {
    let clean = data;
    for (const { find, put } of this.#hidden) clean = replaceAll(clean, find, put);
    return clean;
  }

  stream(): { change(chunk: Buffer): Buffer; rest(): Buffer } {
    let held: Buffer = Buffer.alloc(0);
    return {
      change: (chunk) => {
        if (this.#hidden.length === 0) return chunk;
        const data = this.bytes(held.length > 0 ? Buffer.concat([held, chunk]) : chunk);
        const keep = this.#unfinished(data);
        held = Buffer.from(data.subarray(data.length - keep));
        return data.subarray(0, data.length - keep);
      },
      rest: () => {
        const last = held;
        held = Buffer.alloc(0);
        return last;
      },
    };
  }

  #unfinished(data: Buffer): number {
    let most = 0;
    for (const { find } of this.#hidden) {
      for (let size = Math.min(find.length - 1, data.length); size > most; size--) {
        if (data.subarray(data.length - size).equals(find.subarray(0, size))) {
          most = size;
          break;
        }
      }
    }
    return most;
  }
}

function replaceAll(data: Buffer, find: Buffer, put: Buffer): Buffer {
  let at = data.indexOf(find);
  if (at < 0) return data;
  const parts: Buffer[] = [];
  let from = 0;
  while (at >= 0) {
    parts.push(data.subarray(from, at), put);
    from = at + find.length;
    at = data.indexOf(find, from);
  }
  parts.push(data.subarray(from));
  return Buffer.concat(parts);
}
