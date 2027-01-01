import { type AddressInfo, createServer, type Socket } from 'node:net';
import { afterEach } from 'vitest';

const open: (() => void)[] = [];
afterEach(() => {
  for (const close of open.splice(0)) close();
});

export async function fakeMail(answers: Record<string, string> = {}) {
  const said: string[] = [];
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    let data = false;
    socket.on('error', () => {});
    socket.write(answers.greeting ?? '220 mail.home.example ready\r\n');
    let rest = '';
    socket.on('data', (chunk) => {
      rest += chunk;
      for (let end = rest.indexOf('\r\n'); end >= 0; end = rest.indexOf('\r\n')) {
        const line = rest.slice(0, end);
        rest = rest.slice(end + 2);
        said.push(line);
        if (data) {
          if (line === '.') {
            data = false;
            socket.write('250 2.0.0 Queued\r\n');
          }
          continue;
        }
        const word = line.split(/[ :]/)[0]!;
        const usual = { EHLO: '250-mail\r\n250 SIZE 1000', DATA: '354 Go', QUIT: '221 Bye' }[word] ?? '250 2.1.0 Ok';
        data = word === 'DATA';
        socket.write(`${answers[word] ?? usual}\r\n`);
      }
    });
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  open.push(() => {
    for (const socket of sockets) socket.destroy();
    server.close();
  });
  return { address: `127.0.0.1:${(server.address() as AddressInfo).port}`, said };
}
