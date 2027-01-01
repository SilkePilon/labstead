import type { AddressInfo } from 'node:net';
import { expect, test } from 'vitest';
import { WebSocketServer } from 'ws';
import { later, Typing, take, useHost } from './setup.ts';

test('keeps messages that arrive right at connect, before somebody reads', async () => {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  later(() => server.close());
  server.on('connection', (socket) => {
    for (const text of ['one', 'two', 'three']) socket.send(text);
  });
  await new Promise<void>((ready) => server.once('listening', () => ready()));
  const { port } = server.address() as AddressInfo;
  const { call } = useHost({ link: { via: 'http', address: `http://127.0.0.1:${port}` } });
  const messages = await call('http.socket', ['/', {}, new Typing()]);
  await new Promise((done) => setTimeout(done, 50));
  expect(await take(messages, 3)).toEqual(['one', 'two', 'three']);
});
