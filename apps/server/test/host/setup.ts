import { createServer, type RequestListener } from 'node:http';
import { createServer as createSecure } from 'node:https';
import { type AddressInfo, createServer as createTcp, type Server, type Socket } from 'node:net';
import type { Value } from '@labstead/sandbox';
import { RawJson } from '@labstead/sandbox';
import type { RequestOptions } from '@labstead/sdk';
import { afterEach } from 'vitest';
import {
  type Callbacks,
  createHost,
  type FindWays,
  type HostContext,
  type Link,
  type Seen,
  type Trust,
} from '../../src/host/index.ts';

export class MemoryTrust implements Trust {
  readonly seen = new Map<string, Seen>();

  known(link: string, place: string): string | undefined {
    return this.seen.get(`${link} ${place}`)?.fingerprint;
  }

  remember(link: string, place: string, seen: Seen): void {
    this.seen.set(`${link} ${place}`, seen);
  }
}

const refuse = () => {
  throw new Error('This test does not offer that');
};
export const noCallbacks: Callbacks = {
  items: refuse,
  publish: refuse,
  refresh: refuse,
  keep: { get: refuse, set: refuse, delete: refuse },
  git: { tree: refuse, read: refuse },
  step: refuse,
  note: refuse,
  print: refuse,
  act: refuse,
  run: refuse,
  stream: refuse,
  read: refuse,
  write: refuse,
};

const cleanups: (() => unknown)[] = [];
export const later = (run: () => unknown) => void cleanups.push(run);
afterEach(async () => {
  for (const run of cleanups.splice(0).reverse()) await run();
});

interface Given extends Partial<Omit<HostContext, 'link'>> {
  link?: Partial<Link>;
  trust?: Trust;
  ways?: FindWays;
}

export function useHost({ link = {}, trust = new MemoryTrust(), ways, ...given }: Given = {}) {
  const host = createHost({ trust, ways });
  later(() => host.close());
  const fields = given.fields ?? link.fields ?? {};
  const context: HostContext = {
    secrets: [],
    reach: [],
    callbacks: noCallbacks,
    ...given,
    fields,
    link: { id: 'one', via: 'http', ...link, fields: link.fields ?? fields },
  };
  const call = async (
    name: string,
    args: unknown[] = [],
    more: { signal?: AbortSignal; context?: Partial<HostContext>; box?: string } = {},
  ) =>
    host.call(
      { box: more.box ?? 'box', name, args: args as Value[], signal: more.signal ?? new AbortController().signal },
      { ...context, ...more.context },
    );
  const get = async (path: string, options: RequestOptions = {}): Promise<any> => {
    const answer = await call('http.json', [path, options]);
    return answer instanceof RawJson ? JSON.parse(answer.text) : answer;
  };
  return { host, context, call, get };
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  return (server.address() as AddressInfo).port;
}

function closing(server: Server) {
  const sockets = new Set<Socket>();
  server.on('connection', (socket: Socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  later(() => {
    for (const socket of sockets) socket.destroy();
    return new Promise((done) => server.close(done));
  });
  return sockets;
}

export async function serve(listener: RequestListener, secure?: { key: string; cert: string }) {
  const server = secure ? createSecure(secure, listener) : createServer(listener);
  const sockets = closing(server);
  const port = await listen(server);
  return { server, sockets, port, address: `${secure ? 'https' : 'http'}://127.0.0.1:${port}` };
}

export async function serveTcp(run: (socket: Socket) => void) {
  const server = createTcp({ allowHalfOpen: true }, run);
  const sockets = closing(server);
  return { port: await listen(server), sockets };
}

export async function take<T>(stream: unknown, most = Number.POSITIVE_INFINITY): Promise<T[]> {
  const list: T[] = [];
  for await (const entry of stream as AsyncIterable<T>) {
    list.push(entry);
    if (list.length >= most) break;
  }
  return list;
}

export const text = (chunks: Uint8Array[]) => Buffer.concat(chunks).toString();

export class Typing implements AsyncIterableIterator<unknown> {
  #ready: unknown[] = [];
  #wake: (() => void) | undefined;
  #ended = false;

  [Symbol.asyncIterator](): this {
    return this;
  }

  type(...parts: unknown[]): void {
    this.#ready.push(...parts);
    this.#wake?.();
  }

  end(): void {
    this.#ended = true;
    this.#wake?.();
  }

  async next(): Promise<IteratorResult<unknown>> {
    while (this.#ready.length === 0 && !this.#ended) {
      await new Promise<void>((wake) => {
        this.#wake = wake;
      });
    }
    return this.#ready.length > 0 ? { done: false, value: this.#ready.shift() } : { done: true, value: undefined };
  }

  async return(): Promise<IteratorResult<unknown>> {
    this.end();
    return { done: true, value: undefined };
  }
}
