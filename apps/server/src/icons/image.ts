import { tidySvg } from './svg.ts';

export const pictureKinds = {
  svg: 'image/svg+xml',
  png: 'image/png',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  ico: 'image/x-icon',
} as const;
export type PictureKind = keyof typeof pictureKinds;
export interface Picture {
  kind: PictureKind;
  bytes: Buffer;
  width: number;
  height: number;
}
const MOST_ENTRIES = 64;
const DRAWN = 128;

const readPng = (bytes: Buffer): Picture | null =>
  bytes.length > 32 && bytes.readUInt32BE(0) === 0x89504e47 && bytes.toString('latin1', 12, 16) === 'IHDR'
    ? { kind: 'png', bytes, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
    : null;

const readGif = (bytes: Buffer): Picture | null =>
  bytes.length > 12 && /^GIF8[79]a$/.test(bytes.toString('latin1', 0, 6))
    ? { kind: 'gif', bytes, width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) }
    : null;

const sizeHolders = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
function readJpg(bytes: Buffer): Picture | null {
  if (bytes.length < 12 || bytes.readUInt16BE(0) !== 0xffd8) return null;
  let at = 2;
  while (at + 9 < bytes.length && bytes[at] === 0xff) {
    const mark = bytes[at + 1]!;
    if (sizeHolders.has(mark))
      return { kind: 'jpg', bytes, height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
    at += 2 + Math.max(2, bytes.readUInt16BE(at + 2));
  }
  return null;
}

function readWebp(bytes: Buffer): Picture | null {
  if (bytes.length < 30 || bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP')
    return null;
  const type = bytes.toString('latin1', 12, 16);
  if (type === 'VP8X')
    return { kind: 'webp', bytes, width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
  if (type === 'VP8L') {
    const bits = bytes.readUInt32LE(21);
    return { kind: 'webp', bytes, width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) };
  }
  if (type !== 'VP8 ') return null;
  return { kind: 'webp', bytes, width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
}

function readIco(bytes: Buffer): Picture | null {
  if (bytes.length < 22 || bytes.readUInt32LE(0) !== 0x00010000) return null;
  const count = Math.min(bytes.readUInt16LE(4), MOST_ENTRIES);
  const entries = Array.from({ length: count }, (_, i) => 6 + i * 16)
    .filter((at) => at + 16 <= bytes.length)
    .map((at) => ({
      at,
      width: bytes[at] || 256,
      height: bytes[at + 1] || 256,
      depth: bytes.readUInt16LE(at + 6),
      size: bytes.readUInt32LE(at + 8),
      from: bytes.readUInt32LE(at + 12),
    }))
    .filter(({ size, from }) => size > 40 && from + size <= bytes.length)
    .sort((a, b) => b.width * b.height - a.width * a.height || b.depth - a.depth);
  const best = entries[0];
  if (!best) return null;
  const data = bytes.subarray(best.from, best.from + best.size);
  const inner = readPng(Buffer.from(data));
  if (inner) return inner;
  const head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(1, 4);
  bytes.copy(head, 6, best.at, best.at + 12);
  head.writeUInt32LE(22, 18);
  return { kind: 'ico', bytes: Buffer.concat([head, data]), width: best.width, height: best.height };
}

function readSvg(bytes: Buffer): Picture | null {
  const text = tidySvg(bytes.toString('utf8'));
  if (!text) return null;
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0] ?? '';
  const side = (name: string) =>
    Number(new RegExp(`\\s${name}\\s*=\\s*["']([\\d.]+)(?:px)?["']`, 'i').exec(tag)?.[1]) || 0;
  const given = /\sviewBox\s*=\s*["']([^"']+)["']/i
    .exec(tag)?.[1]
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  const box = given?.length === 4 && given.every(Number.isFinite) ? given : [0, 0, side('width'), side('height')];
  const [width, height] = [box[2]!, box[3]!];
  if (width <= 0 || height <= 0) return { kind: 'svg', bytes: Buffer.from(text), width: 1, height: 1 };
  const scale = DRAWN / Math.max(width, height);
  const sizes = `viewBox="${box.join(' ')}" width="${width * scale}" height="${height * scale}"`;
  const plain = tag
    .replace(/\s(width|height|viewBox)\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/^<svg/i, () => `<svg ${sizes}`);
  return { kind: 'svg', bytes: Buffer.from(text.replace(tag, () => plain)), width, height };
}

const readers = [readPng, readIco, readWebp, readJpg, readGif, readSvg];
export function readPicture(bytes: Buffer): Picture | null {
  for (const read of readers) {
    const found = read(bytes);
    if (found) return found.width > 0 && found.height > 0 ? found : null;
  }
  return null;
}
