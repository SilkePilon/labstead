import { createHash } from 'node:crypto';

type Value = number | string | Buffer | Value[] | { [key: string]: Value };

function encode(value: Value): Buffer {
  if (typeof value === 'number') return Buffer.from(`i${value}e`);
  if (typeof value === 'string') return encode(Buffer.from(value));
  if (Buffer.isBuffer(value)) return Buffer.concat([Buffer.from(`${value.length}:`), value]);
  if (Array.isArray(value)) return Buffer.concat([Buffer.from('l'), ...value.map(encode), Buffer.from('e')]);
  const pairs = Object.keys(value)
    .sort()
    .flatMap((key) => [encode(key), encode(value[key])]);
  return Buffer.concat([Buffer.from('d'), ...pairs, Buffer.from('e')]);
}

const sha1 = (data: Buffer) => createHash('sha1').update(data).digest();

export function emptyFileTorrent(name: string, size: number, seedUrl?: string): Buffer {
  const pieceSize = 4 * 1024 * 1024;
  const whole = sha1(Buffer.alloc(pieceSize));
  const rest = size % pieceSize;
  const pieces = [
    ...Array<Buffer>(Math.floor(size / pieceSize)).fill(whole),
    ...(rest > 0 ? [sha1(Buffer.alloc(rest))] : []),
  ];
  const info = { name, length: size, 'piece length': pieceSize, pieces: Buffer.concat(pieces) };
  return encode(seedUrl ? { info, 'url-list': [seedUrl] } : { info });
}
