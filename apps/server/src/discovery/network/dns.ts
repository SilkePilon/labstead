export interface Answer {
  name: string;
  type: number;
  data: { target?: string; port?: number; address?: string; words?: Record<string, string> };
}
const types = { A: 1, PTR: 12, TXT: 16, SRV: 33 } as const;
type Type = keyof typeof types;
const text = new TextDecoder();

export function writeQuestion(names: string[], type: Type = 'PTR'): Uint8Array {
  const parts: number[] = [0, 0, 0, 0, names.length >> 8, names.length & 255, 0, 0, 0, 0, 0, 0];
  for (const name of names) {
    for (const label of name.split('.').filter(Boolean)) {
      const bytes = new TextEncoder().encode(label);
      parts.push(bytes.length, ...bytes);
    }
    parts.push(0, 0, types[type], 0x80, 1);
  }
  return new Uint8Array(parts);
}

function readName(data: DataView, from: number): [name: string, next: number] {
  const labels: string[] = [];
  let at = from;
  let next = -1;
  for (let jumps = 0; jumps < 20; ) {
    const size = data.getUint8(at);
    if (size >= 0xc0) {
      if (next < 0) next = at + 2;
      at = ((size & 0x3f) << 8) | data.getUint8(at + 1);
      jumps++;
      continue;
    }
    at++;
    if (size === 0) break;
    labels.push(text.decode(new Uint8Array(data.buffer, data.byteOffset + at, size)));
    at += size;
  }
  return [labels.join('.'), next < 0 ? at : next];
}

export function readAnswers(message: Uint8Array): Answer[] {
  const data = new DataView(message.buffer, message.byteOffset, message.byteLength);
  const answers: Answer[] = [];
  try {
    const questions = data.getUint16(4);
    const count = data.getUint16(6) + data.getUint16(8) + data.getUint16(10);
    let at = 12;
    for (let index = 0; index < questions; index++) at = readName(data, at)[1] + 4;
    for (let index = 0; index < count; index++) {
      const [name, next] = readName(data, at);
      const type = data.getUint16(next);
      const size = data.getUint16(next + 8);
      const start = next + 10;
      at = start + size;
      const one: Answer = { name, type, data: {} };
      if (type === types.PTR) one.data.target = readName(data, start)[0];
      else if (type === types.SRV)
        Object.assign(one.data, { port: data.getUint16(start + 4), target: readName(data, start + 6)[0] });
      else if (type === types.A)
        one.data.address = [...new Uint8Array(message.buffer, message.byteOffset + start, 4)].join('.');
      else if (type === types.TXT) {
        const words: Record<string, string> = {};
        for (let place = start; place < at; ) {
          const length = data.getUint8(place);
          const [key = '', ...value] = text
            .decode(new Uint8Array(message.buffer, message.byteOffset + place + 1, length))
            .split('=');
          if (key) words[key.toLowerCase()] = value.join('=');
          place += length + 1;
        }
        one.data.words = words;
      }
      answers.push(one);
    }
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
  }
  return answers;
}
