import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

const MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const frame = (code: number, body: Buffer) => {
  const long = body.length > 125;
  const head = Buffer.alloc(long ? 4 : 2);
  head[0] = 0x80 | code;
  head[1] = long ? 126 : body.length;
  if (long) head.writeUInt16BE(body.length, 2);
  return Buffer.concat([head, body]);
};
export interface Socket {
  send(text: string): void;
  close(code: number, reason: string): void;
}
export function accept(
  request: IncomingMessage,
  stream: Duplex,
  heard: (text: string) => void,
  gone: () => void,
): Socket {
  const key = createHash('sha1')
    .update(request.headers['sec-websocket-key'] + MAGIC)
    .digest('base64');
  stream.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`,
  );
  let waiting = Buffer.alloc(0);
  stream.on('data', (part: Buffer) => {
    waiting = Buffer.concat([waiting, part]);
    while (waiting.length >= 6) {
      const short = waiting[1]! & 127;
      const start = short === 126 ? 4 : 2;
      const size = short === 126 ? waiting.readUInt16BE(2) : short;
      if (waiting.length < start + 4 + size) return;
      const mask = waiting.subarray(start, start + 4);
      const body = Buffer.from(waiting.subarray(start + 4, start + 4 + size).map((byte, i) => byte ^ mask[i % 4]!));
      const code = waiting[0]! & 15;
      waiting = waiting.subarray(start + 4 + size);
      if (code === 8) stream.end(frame(8, body));
      else if (code === 1) heard(body.toString());
    }
  });
  stream.on('close', gone);
  stream.on('error', gone);
  return {
    send: (text) => void stream.write(frame(1, Buffer.from(text))),
    close(code, reason) {
      const body = Buffer.alloc(2);
      body.writeUInt16BE(code);
      stream.end(frame(8, Buffer.concat([body, Buffer.from(reason)])));
    },
  };
}
