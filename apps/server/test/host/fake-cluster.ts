import type { IncomingMessage } from 'node:http';
import { connect } from 'node:net';
import { type WebSocket, WebSocketServer } from 'ws';
import type { Way } from '../../src/host/index.ts';
import { later, serve } from './setup.ts';

interface FakeService {
  port: number;
  pods: Record<string, number>;
}

const portBytes = (channel: number, port: number) => Buffer.from([channel, port & 255, port >> 8]);

function forward(socket: WebSocket, port: number): void {
  socket.send(portBytes(0, port));
  socket.send(portBytes(1, port));
  const raw = connect({ port, host: '127.0.0.1' });
  raw.on('data', (chunk: Buffer) => socket.send(Buffer.concat([Buffer.of(0), chunk])));
  raw.on('error', () => socket.send(Buffer.from(`\x01dial tcp4 127.0.0.1:${port}: connect: connection refused`)));
  raw.on('close', () => socket.close());
  socket.on('message', (data: Buffer) => raw.write(data.subarray(1)));
  socket.on('close', () => raw.destroy());
}

export async function fakeCluster(services: Record<string, FakeService>, { name = 'Rack', allowed = true } = {}) {
  const seen = { forwards: [] as string[], open: 0, most: 0, asked: [] as string[] };
  const state = { allowed, services };
  const { server, address } = await serve((request, response) => {
    const url = new URL(request.url ?? '', 'http://cluster');
    seen.asked.push(url.pathname);
    const answer = (status: number, body: object) =>
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    const [, space, id] = /^\/api\/v1\/namespaces\/([^/]+)\/services\/([^/]+)$/.exec(url.pathname) ?? [];
    const found = state.services[`${space}/${id}`];
    if (id) {
      if (!found) return answer(404, { message: 'not found' });
      return answer(200, {
        metadata: { name: id, namespace: space },
        spec: { clusterIP: '10.43.7.7', ports: [{ name: 'web', port: found.port }] },
      });
    }
    const [, sliceSpace] =
      /^\/apis\/discovery\.k8s\.io\/v1\/namespaces\/([^/]+)\/endpointslices$/.exec(url.pathname) ?? [];
    if (sliceSpace) {
      const service = url.searchParams.get('labelSelector')?.split('=')[1];
      const pods = Object.entries(state.services[`${sliceSpace}/${service}`]?.pods ?? {});
      const items = pods.map(([pod, port]) => ({
        ports: [{ name: 'web', port, protocol: 'TCP' }],
        endpoints: [{ conditions: { ready: true }, targetRef: { kind: 'Pod', name: pod } }],
      }));
      return answer(200, { items });
    }
    return answer(404, { message: 'not found' });
  });
  const sockets = new WebSocketServer({ noServer: true, handleProtocols: () => 'v4.channel.k8s.io' });
  later(() => sockets.close());
  server.on('upgrade', (request: IncomingMessage, raw, head) => {
    const url = new URL(request.url ?? '', 'http://cluster');
    const pod = url.pathname.split('/')[6]!;
    const port = Number(url.searchParams.get('ports'));
    const refuse = (status: string) => raw.end(`HTTP/1.1 ${status}\r\ncontent-length: 0\r\nconnection: close\r\n\r\n`);
    if (!state.allowed) return refuse('403 Forbidden');
    if (!Object.values(state.services).some(({ pods }) => pods[pod] === port)) return refuse('404 Not Found');
    seen.forwards.push(pod);
    seen.most = Math.max(seen.most, ++seen.open);
    sockets.handleUpgrade(request, raw, head, (socket) => {
      socket.on('close', () => seen.open--);
      forward(socket, port);
    });
  });
  const way = (more: Partial<Way> = {}): Way => ({
    link: { id: name, via: 'kubernetes', address, fields: { token: 'cluster-token' } },
    ...{ name, home: false },
    ...more,
  });
  return { seen, state, way, sockets };
}
