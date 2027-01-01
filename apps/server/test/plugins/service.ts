import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface Asked {
  method: string;
  path: string;
  key: string | undefined;
  body: string;
}
type Answer = unknown | ((asked: Asked) => unknown);

export const createService = async () => {
  const asked: Asked[] = [];
  const listeners = new Set<ServerResponse>();
  const house = {
    version: '1.2',
    key: 'right' as string | null,
    cannot: undefined as string[] | undefined,
    same: undefined as string | undefined,
    apps: [
      { id: 'web', name: 'Web', state: 'running', memory: 1000, machines: ['h1'], addresses: ['127.0.0.1:1'] },
      { id: 'db', name: 'Db', state: 'stopped', machines: ['h1'] },
    ] as Record<string, unknown>[],
    hosts: [{ id: 'h1', name: 'Mini', state: 'online', type: 'physical', memorySize: 8e9 }] as Record<
      string,
      unknown
    >[],
    parts: [{ id: 'p1', name: 'web-1', state: 'running', type: 'container', app: 'web', machine: 'h1' }] as Record<
      string,
      unknown
    >[],
    answers: new Map<string, Answer>(),
  };
  const routes: Record<string, () => unknown> = {
    '/info': () => ({ version: house.version, cannot: house.cannot, same: house.same }),
    '/apps': () => ({ apps: house.apps, hosts: house.hosts }),
    '/parts': () => house.parts,
    '/files': () => house.apps.map(({ id }) => ({ id, file: `/stacks/${id}.yaml` })),
    '/run': () => ({ out: '6.1.0', code: 0 }),
  };
  const read = async (request: IncomingMessage) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    return text;
  };
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url!, 'http://house');
    const one: Asked = {
      ...{ method: request.method!, path: request.url!, key: request.headers['x-key'] as string | undefined },
      body: await read(request),
    };
    asked.push(one);
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body ?? null));
    };
    const own = house.answers.get(pathname);
    if (own !== undefined) {
      const answer = (typeof own === 'function' ? await own(one) : own) as { status?: number } | undefined;
      if (answer?.status) return send(answer.status, answer);
      return send(200, answer);
    }
    if (house.key !== null && one.key !== house.key) return send(401, { error: 'key' });
    if (pathname === '/events') {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.write(': hello\n\n');
      listeners.add(response);
      request.on('close', () => listeners.delete(response));
      return undefined;
    }
    const route = routes[pathname];
    return route ? send(200, route()) : send(request.method === 'POST' ? 200 : 404, {});
  });
  let port = 0;
  const open = () =>
    new Promise<void>((resolve) => {
      server.listen(port, '127.0.0.1', () => {
        port = (server.address() as AddressInfo).port;
        resolve();
      });
    });
  const close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  await open();
  return {
    ...{ house, asked, open, close },
    address: `http://127.0.0.1:${port}`,
    count: (path: string) => asked.filter((one) => one.path.split('?')[0] === path).length,
    say(data: string) {
      for (const one of listeners) one.write(`data: ${data}\n\n`);
    },
  };
};
export type Service = Awaited<ReturnType<typeof createService>>;
