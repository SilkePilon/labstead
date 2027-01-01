import { crc32, deflateSync } from 'node:zlib';

type Color = [red: number, green: number, blue: number, alpha?: number];
const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const head = Buffer.alloc(4);
  const tail = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  tail.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, tail]);
};
export function png(width: number, height = width, color: Color = [40, 120, 220], ground?: Color): Buffer {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 6, 0, 0, 0], 8);
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const isIn = Math.hypot((x + 0.5) / width - 0.5, (y + 0.5) / height - 0.5) < 0.36;
      const [red, green, blue, alpha = 255] = isIn ? color : (ground ?? [0, 0, 0, 0]);
      rows.set([red, green, blue, alpha], y * (width * 4 + 1) + 1 + x * 4);
    }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const bitmap = (size: number) => {
  const head = Buffer.alloc(40);
  head.writeUInt32LE(40, 0);
  head.writeInt32LE(size, 4);
  head.writeInt32LE(size * 2, 8);
  head.writeUInt16LE(1, 12);
  head.writeUInt16LE(32, 14);
  return Buffer.concat([head, Buffer.alloc(size * size * 4, 200), Buffer.alloc((Math.ceil(size / 32) * 4 * size) | 0)]);
};
export function ico(...images: (number | Buffer)[]): Buffer {
  const head = Buffer.alloc(6 + images.length * 16);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  const bodies = images.map((image) => (typeof image === 'number' ? bitmap(image) : image));
  let from = head.length;
  for (const [i, body] of bodies.entries()) {
    const image = images[i]!;
    const size = typeof image === 'number' ? image : image.readUInt32BE(16);
    const at = 6 + i * 16;
    head.set([size % 256, size % 256, 0, 0, 1, 0, 32, 0], at);
    head.writeUInt32LE(body.length, at + 8);
    head.writeUInt32LE(from, at + 12);
    from += body.length;
  }
  return Buffer.concat([head, ...bodies]);
}
export const svg = (inner = '<circle r="5" fill="#2878dc"/>', tag = 'viewBox="0 0 10 10"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${tag}>${inner}</svg>`;
