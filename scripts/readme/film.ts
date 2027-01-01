const chunk = (name: string, data: Buffer) => {
  const head = Buffer.alloc(8);
  head.write(name, 0, 'latin1');
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
};
const small = (value: number) => Buffer.from([value & 255, (value >> 8) & 255, (value >> 16) & 255]);

function* chunksOf(picture: Buffer) {
  for (let at = 12; at < picture.length; ) {
    const length = picture.readUInt32LE(at + 4);
    const end = at + 8 + length + (length % 2);
    yield { name: picture.toString('latin1', at, at + 4), whole: picture.subarray(at, end) };
    at = end;
  }
}
const pixels = new Set(['VP8L', 'VP8 ', 'ALPH']);
const REPLACE = 2;
const ANIMATED = 0x12;

export const film = (pictures: Buffer[], wide: number, tall: number, ms: number): Buffer => {
  const box = Buffer.concat([small(wide - 1), small(tall - 1)]);
  const frames = pictures.map((picture) => {
    const data = [...chunksOf(picture)].filter(({ name }) => pixels.has(name)).map(({ whole }) => whole);
    return chunk('ANMF', Buffer.concat([small(0), small(0), box, small(ms), Buffer.from([REPLACE]), ...data]));
  });
  const body = Buffer.concat([
    Buffer.from('WEBP'),
    chunk('VP8X', Buffer.concat([Buffer.from([ANIMATED, 0, 0, 0]), box])),
    chunk('ANIM', Buffer.alloc(6)),
    ...frames,
  ]);
  return chunk('RIFF', body);
};
