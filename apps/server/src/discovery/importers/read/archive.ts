import { gunzipSync, inflateRawSync } from 'node:zlib';
import { Unreadable } from '../types.ts';

const MOST_BYTES = 100 * 2 ** 20;
const MOST_FILES = 5000;
const latin = new TextDecoder('latin1');
const utf8 = new TextDecoder();

export const isZip = (data: Uint8Array) => data[0] === 0x50 && data[1] === 0x4b;
export const isGzip = (data: Uint8Array) => data[0] === 0x1f && data[1] === 0x8b;
const plain = (name: string) => name.replace(/^(\.?\/)+/, '');

export function unzip(data: Uint8Array): Record<string, Uint8Array> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = data.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Unreadable('This zip file is not complete');
  const count = Math.min(view.getUint16(end + 10, true), MOST_FILES);
  const files: Record<string, Uint8Array> = {};
  let at = view.getUint32(end + 16, true);
  let left = MOST_BYTES;
  for (let index = 0; index < count && view.getUint32(at, true) === 0x02014b50; index++) {
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const start = view.getUint32(at + 42, true);
    const name = utf8.decode(data.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (name.endsWith('/')) continue;
    const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true);
    const body = data.subarray(from, from + packed);
    const file = method === 8 ? inflateRawSync(body, { maxOutputLength: left }) : body;
    left -= file.length;
    if (left <= 0) throw new Unreadable('This zip file is too large');
    files[plain(name)] = file;
  }
  return files;
}

export function untar(data: Uint8Array): Record<string, Uint8Array> {
  const bytes = isGzip(data) ? gunzipSync(data, { maxOutputLength: MOST_BYTES }) : data;
  const files: Record<string, Uint8Array> = {};
  const word = (from: number, length: number) => latin.decode(bytes.subarray(from, from + length)).split('\0')[0]!;
  for (let at = 0; at + 512 <= bytes.length; ) {
    const name = word(at, 100);
    if (!name) break;
    const size = Number.parseInt(word(at + 124, 12).trim() || '0', 8);
    if (!Number.isFinite(size)) break;
    const folder = word(at + 257, 5) === 'ustar' ? word(at + 345, 155) : '';
    const type = word(at + 156, 1);
    if (type === '' || type === '0')
      files[plain(folder ? `${folder}/${name}` : name)] = bytes.subarray(at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}
