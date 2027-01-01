import { join, toBytes, toText } from './bytes.ts';

export interface Entry {
  name: string;
  type: 'file' | 'folder' | 'link' | 'other';
  mode: number;
  uid: number;
  gid: number;
  mtime: number;
  link: string;
  data: Uint8Array;
}

const BLOCK = 512;
const types: Record<string, Entry['type']> = { '0': 'file', '\0': 'file', '': 'file', '5': 'folder', '2': 'link' };

const cut = (bytes: Uint8Array, from: number, size: number) => {
  const field = bytes.subarray(from, from + size);
  const end = field.indexOf(0);
  return toText(end < 0 ? field : field.subarray(0, end));
};

function readNumber(bytes: Uint8Array, from: number, size: number): number {
  if ((bytes[from]! & 0x80) === 0) return Number.parseInt(cut(bytes, from, size).trim() || '0', 8);
  let value = bytes[from]! & 0x7f;
  for (let index = from + 1; index < from + size; index++) value = value * 256 + bytes[index]!;
  return value;
}

function readRecords(bytes: Uint8Array): Record<string, string> {
  const records: Record<string, string> = {};
  let at = 0;
  while (at < bytes.byteLength) {
    const space = bytes.indexOf(32, at);
    const size = space < 0 ? 0 : Number(toText(bytes.subarray(at, space)));
    if (!size) break;
    const record = toText(bytes.subarray(space + 1, at + size - 1));
    const split = record.indexOf('=');
    records[record.slice(0, split)] = record.slice(split + 1);
    at += size;
  }
  return records;
}

export function readTar(bytes: Uint8Array): Entry[] {
  const entries: Entry[] = [];
  let at = 0;
  let extra: Record<string, string> = {};
  while (at + BLOCK <= bytes.byteLength && bytes[at] !== 0) {
    const head = bytes.subarray(at, at + BLOCK);
    const flag = cut(head, 156, 1);
    const size = Number(extra.size ?? readNumber(head, 124, 12));
    const data = bytes.subarray(at + BLOCK, at + BLOCK + size);
    at += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
    if (flag === 'x') extra = { ...extra, ...readRecords(data) };
    else if (flag === 'L') extra = { ...extra, path: cut(data, 0, data.byteLength) };
    else if (flag === 'K') extra = { ...extra, linkpath: cut(data, 0, data.byteLength) };
    else if (flag !== 'g') {
      const before = cut(head, 257, 5) === 'ustar' ? cut(head, 345, 155) : '';
      const name = cut(head, 0, 100);
      entries.push({
        name: extra.path ?? (before ? `${before}/${name}` : name),
        type: types[flag] ?? 'other',
        mode: readNumber(head, 100, 8) & 0o7777,
        uid: Number(extra.uid ?? readNumber(head, 108, 8)),
        gid: Number(extra.gid ?? readNumber(head, 116, 8)),
        mtime: Number(extra.mtime ?? readNumber(head, 136, 12)),
        link: extra.linkpath ?? cut(head, 157, 100),
        data,
      });
      extra = {};
    }
  }
  return entries;
}

type Written = Pick<Entry, 'name'> & Partial<Omit<Entry, 'name'>>;
const flags = { file: '0', folder: '5', link: '2', other: '0' } as const;

function writeHead(name: string, size: number, flag: string, entry: Partial<Entry>): Uint8Array {
  const head = new Uint8Array(BLOCK);
  const put = (at: number, text: string) => head.set(toBytes(text), at);
  const octal = (at: number, width: number, value: number) =>
    put(
      at,
      `${Math.trunc(value)
        .toString(8)
        .padStart(width - 1, '0')}\0`,
    );
  head.set(toBytes(name).subarray(0, 100), 0);
  octal(100, 8, entry.mode ?? (flag === '5' ? 0o755 : 0o644));
  octal(108, 8, entry.uid ?? 0);
  octal(116, 8, entry.gid ?? 0);
  octal(124, 12, size);
  octal(136, 12, entry.mtime ?? Date.now() / 1000);
  put(148, '        ');
  put(156, flag);
  head.set(toBytes(entry.link ?? '').subarray(0, 100), 157);
  put(257, 'ustar\u000000');
  put(
    148,
    `${head
      .reduce((sum, byte) => sum + byte, 0)
      .toString(8)
      .padStart(6, '0')}\0 `,
  );
  return head;
}

const fill = (size: number) => new Uint8Array(Math.ceil(size / BLOCK) * BLOCK - size);

function record(key: string, value: string): string {
  const plain = ` ${key}=${value}\n`;
  const length = toBytes(plain).byteLength;
  let size = length + 1;
  while (`${size}`.length + length !== size) size = `${size}`.length + length;
  return `${size}${plain}`;
}

export function writeTar(entries: Written[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const add = (name: string, flag: string, data: Uint8Array, entry: Partial<Entry>) =>
    parts.push(writeHead(name, data.byteLength, flag, entry), data, fill(data.byteLength));
  for (const entry of entries) {
    const data = entry.data ?? new Uint8Array(0);
    if (toBytes(entry.name).byteLength > 100) add('pax', 'x', toBytes(record('path', entry.name)), {});
    add(entry.name, flags[entry.type ?? 'file'], data, entry);
  }
  return join([...parts, new Uint8Array(BLOCK * 2)]);
}
