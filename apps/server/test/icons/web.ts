import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

type Reply = string | Buffer | ((request: IncomingMessage, answer: ServerResponse) => void);
export interface Web {
  port: number;
  asked: string[];
  sites: Record<string, Record<string, Reply>>;
  address(host: string, path?: string): string;
  close(): Promise<unknown>;
}

export const to =
  (where: string, status = 302): Reply =>
  (_, answer) =>
    answer.writeHead(status, { location: where }).end();
export const fails =
  (status: number, body = ''): Reply =>
  (_, answer) =>
    answer.writeHead(status, { 'content-type': 'text/html' }).end(body);
export const page = (head: string, body = '<div id="root"></div>') =>
  `<!doctype html><html><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`;

export async function startWeb(): Promise<Web> {
  const asked: string[] = [];
  const sites: Web['sites'] = {};
  const server: Server = createServer((request, answer) => {
    const host = (request.headers.host ?? '').replace(/:\d+$/, '');
    const path = request.url ?? '/';
    asked.push(`${request.method} ${host}${path}`);
    const site = sites[host];
    const reply = site?.[path] ?? site?.['*'];
    if (reply === undefined) answer.writeHead(404, { 'content-type': 'text/plain' }).end('404 page not found\n');
    else if (typeof reply === 'function') reply(request, answer);
    else answer.writeHead(200, { 'content-type': typeof reply === 'string' ? 'text/html' : 'image/png' }).end(reply);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return {
    ...{ port, asked, sites },
    address: (host, path = '/') => `http://${host}:${port}${path}`,
    close: () =>
      new Promise((done) => {
        server.close(done);
        server.closeAllConnections();
      }),
  };
}
