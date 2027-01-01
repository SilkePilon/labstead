import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer as createWeb, type IncomingMessage, type ServerResponse, type Server as Web } from 'node:http';
import { type AddressInfo, createServer as createLine, type Server as Line, type Socket } from 'node:net';
import type { Duplex, Readable } from 'node:stream';
import { HostError } from '@labstead/sdk/runtime';
import { LARGEST_ANSWER } from '../limits.ts';

export type Service = 'git-upload-pack' | 'git-receive-pack';
export interface Asked {
  method: string;
  path: string;
  headers: Record<string, string>;
  body?: Uint8Array;
}
export interface Reached {
  status: number;
  type?: string;
  body: Readable;
}
export type Remote =
  { kind: 'web'; ask(asked: Asked): Promise<Reached> } | { kind: 'line'; open(service: Service): Promise<Duplex> };
export interface Passage {
  address: string;
  fault: HostError | undefined;
  close(): void;
}

interface Session {
  remote: Remote;
  writes: boolean;
  passed: number;
  passage: Passage;
}

const LARGEST_REPO = 2 ** 30;
const IDLE_MS = 30_000;
const passedHeaders = ['content-type', 'accept', 'git-protocol', 'content-encoding'];
const services: readonly string[] = ['git-upload-pack', 'git-receive-pack'];
const dumbFile =
  /^\/(?:HEAD|info\/refs|objects\/(?:info\/[\w./-]+|[0-9a-f]{2}\/[0-9a-f]+|pack\/pack-[0-9a-f]+\.(?:pack|idx)))$/;

const readAll = async (message: IncomingMessage) => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of message as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > LARGEST_ANSWER) throw new HostError('large', 'The commit is too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
};

const allows = ({ writes }: Session, method: string, path: string, service: string | null) => {
  if (method === 'POST') return path === '/git-upload-pack' || (writes && path === '/git-receive-pack');
  if (method !== 'GET') return false;
  if (service !== null) return path === '/info/refs' && (service === 'git-upload-pack' || writes);
  return dumbFile.test(path);
};

class Relay {
  readonly #sessions = new Map<string, Session>();
  #web: Promise<Web> | undefined;
  #line: Promise<Line> | undefined;
  #idle: NodeJS.Timeout | undefined;

  async open(remote: Remote, writes: boolean): Promise<Passage> {
    clearTimeout(this.#idle);
    const key = randomBytes(24).toString('hex');
    const server = remote.kind === 'web' ? (this.#web ??= this.#openWeb()) : (this.#line ??= this.#openLine());
    const { port } = (await server).address() as AddressInfo;
    const passage: Passage = {
      address: `${remote.kind === 'web' ? 'http' : 'git'}://127.0.0.1:${port}/${key}`,
      fault: undefined,
      close: () => {
        this.#sessions.delete(key);
        if (this.#sessions.size === 0) this.#rest();
      },
    };
    this.#sessions.set(key, { remote, writes, passed: 0, passage });
    return passage;
  }

  #rest(): void {
    clearTimeout(this.#idle);
    this.#idle = setTimeout(() => {
      for (const server of [this.#web, this.#line]) void server?.then((one) => one.close());
      this.#web = undefined;
      this.#line = undefined;
    }, IDLE_MS);
    this.#idle.unref();
  }

  async #openWeb(): Promise<Web> {
    const server = createWeb((request, response) => {
      this.#answer(request, response).catch(() => response.destroy());
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    server.unref();
    return server;
  }

  async #openLine(): Promise<Line> {
    const server = createLine((socket) => {
      socket.on('error', () => {});
      this.#connect(socket).catch(() => socket.destroy());
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    server.unref();
    return server;
  }

  #count(session: Session, size: number): void {
    session.passed += size;
    if (session.passed <= LARGEST_REPO) return;
    session.passage.fault = new HostError('large', 'The repository is larger than 1 GB');
    throw session.passage.fault;
  }

  async #answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', 'http://relay');
    const [, key = '', rest = ''] = /^\/([0-9a-f]+)(\/.*)$/.exec(url.pathname) ?? [];
    const session = this.#sessions.get(key);
    const method = request.method ?? 'GET';
    if (session?.remote.kind !== 'web' || !allows(session, method, rest, url.searchParams.get('service'))) {
      response.writeHead(404).end();
      return;
    }
    try {
      const headers = Object.fromEntries(
        passedHeaders.flatMap((name) => (request.headers[name] ? [[name, String(request.headers[name])]] : [])),
      );
      const body = method === 'POST' ? await readAll(request) : undefined;
      const reached = await session.remote.ask({ method, path: rest + url.search, headers, ...(body ? { body } : {}) });
      response.writeHead(reached.status, reached.type ? { 'content-type': reached.type } : {});
      for await (const chunk of reached.body as AsyncIterable<Buffer>) {
        this.#count(session, chunk.length);
        if (!response.write(chunk)) await once(response, 'drain');
      }
      response.end();
    } catch (error) {
      if (error instanceof HostError) session.passage.fault ??= error;
      if (response.headersSent) response.destroy();
      else response.writeHead(502).end();
    }
  }

  async #connect(socket: Socket): Promise<void> {
    const first = await firstLine(socket);
    const [, service = '', key = ''] = /^(git-[a-z-]+) \/([0-9a-f]+)$/.exec(first.split('\0', 1)[0]!) ?? [];
    const session = this.#sessions.get(key);
    if (session?.remote.kind !== 'line' || !services.includes(service)) return void socket.destroy();
    if (service === 'git-receive-pack' && !session.writes) return void socket.destroy();
    try {
      const line = await session.remote.open(service as Service);
      const end = () => {
        line.destroy();
        socket.destroy();
      };
      line.on('data', (chunk: Buffer) => {
        try {
          this.#count(session, chunk.length);
        } catch {
          end();
        }
      });
      line.on('error', end);
      socket.on('close', () => line.destroy());
      line.pipe(socket);
      socket.pipe(line);
    } catch (error) {
      if (error instanceof HostError) session.passage.fault ??= error;
      socket.destroy();
    }
  }
}

async function firstLine(socket: Socket): Promise<string> {
  let seen = Buffer.alloc(0);
  for (;;) {
    const chunk = socket.read() as Buffer | null;
    if (chunk === null) {
      if (socket.readableEnded || socket.destroyed) throw new HostError('connect');
      await Promise.race([once(socket, 'readable'), once(socket, 'close')]);
      continue;
    }
    seen = Buffer.concat([seen, chunk]);
    const size = Number.parseInt(seen.subarray(0, 4).toString('latin1'), 16);
    if (!(size > 4 && size < 2000) && seen.length >= 4) throw new HostError('input');
    if (seen.length < size || seen.length < 4) continue;
    if (seen.length > size) socket.unshift(seen.subarray(size));
    return seen.subarray(4, size).toString('latin1');
  }
}

export const relay = new Relay();
