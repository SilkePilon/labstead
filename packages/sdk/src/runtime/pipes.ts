import type { Pipe, Shell, Signal, Socket, TcpPipe } from '../lab.ts';
import type { BoxCall } from './box.ts';
import { restoreError } from './errors.ts';
import { arrived, type Incoming, type Opened } from './incoming.ts';
import { Outbox } from './outbox.ts';

export interface Size {
  cols: number;
  rows: number;
}
type Ask = BoxCall['host'];

async function open<In, Out>(ask: Ask, name: string, args: unknown[], signal?: Signal) {
  const outbox = new Outbox<Out>();
  try {
    const incoming = arrived((await ask(name, [...args, outbox], { signal })) as Opened<In>, signal);
    return { incoming, outbox };
  } catch (error) {
    throw restoreError(error);
  }
}

const join = <In, Out>({ incoming, outbox }: { incoming: Incoming<In>; outbox: Outbox<Out> }) => ({
  [Symbol.asyncIterator]: () => incoming,
  send: (data: Out) => outbox.send(data),
  close: () => {
    void outbox.return();
    void incoming.return();
  },
});

export async function openPipe(ask: Ask, name: string, args: unknown[], signal?: Signal): Promise<Pipe> {
  const opened = await open<Uint8Array, string | Uint8Array>(ask, name, args, signal);
  return { ...join(opened), end: async () => opened.outbox.end() };
}

export async function openTcp(ask: Ask, args: unknown[]): Promise<TcpPipe> {
  const opened = await open<Uint8Array, string | Uint8Array | { secure: true }>(ask, 'tcp', args);
  return {
    ...join(opened),
    end: async () => opened.outbox.end(),
    secure: () => opened.outbox.send({ secure: true }),
  };
}

export async function openSocket(ask: Ask, name: string, args: unknown[]): Promise<Socket> {
  return join(await open<string | Uint8Array, string | Uint8Array>(ask, name, args));
}

export async function openShell(ask: Ask, name: string, args: unknown[]): Promise<Shell> {
  const opened = await open<Uint8Array, string | Uint8Array | Size>(ask, name, args);
  return {
    ...join(opened),
    end: async () => opened.outbox.end(),
    resize: (cols, rows) => opened.outbox.send({ cols, rows }),
  };
}
