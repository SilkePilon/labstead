import { type IncomingHttpHeaders, request as plainRequest } from 'node:http';
import { request as secureRequest } from 'node:https';
import { connect, isIP } from 'node:net';
import type { Duplex } from 'node:stream';
import { setTimeout as pause } from 'node:timers/promises';
import { connect as connectTls } from 'node:tls';
import type { Finds } from '@labstead/sdk';

export interface Heard {
  status: number;
  headers: IncomingHttpHeaders;
  text: string;
}
const MOST_BYTES = 256 * 1024;
const WAIT = 2500;
const REFUSAL_MS = 400;
export type Open = (host: string, port: number, signal: AbortSignal) => Promise<Duplex>;

const through =
  ({ protocol, hostname, port }: URL, open: Open, signal: AbortSignal) =>
  (_options: unknown, done: (error: Error | null, stream: Duplex) => void): undefined => {
    const secure = protocol === 'https:';
    open(hostname, Number(port) || (secure ? 443 : 80), signal).then(
      (raw) => {
        const name = isIP(hostname) ? {} : { servername: hostname };
        const stream = secure ? connectTls({ socket: raw, rejectUnauthorized: false, ...name }) : raw;
        for (const one of [raw, stream]) one.on('error', () => {});
        if (signal.aborted) stream.destroy();
        done(null, stream);
      },
      (error: Error) => done(error, undefined as never),
    );
  };

export async function listens(open: Open, host: string, port: number, signal: AbortSignal): Promise<boolean> {
  const stream = await open(host, port, signal).catch(() => undefined);
  if (!stream) return false;
  let closed = false;
  stream
    .on('error', () => {})
    .on('close', () => {
      closed = true;
    });
  await pause(REFUSAL_MS);
  stream.destroy();
  return !closed;
}

export function ask(
  url: string,
  { wait = WAIT, signal, open }: { wait?: number; signal?: AbortSignal; open?: Open | undefined } = {},
): Promise<Heard | null> {
  return new Promise((resolve) => {
    const limit = AbortSignal.any([AbortSignal.timeout(wait), ...(signal ? [signal] : [])]);
    const chunks: Buffer[] = [];
    let size = 0;
    const options = {
      signal: limit,
      ...(open ? { createConnection: through(new URL(url), open, limit) as never } : { agent: false as const }),
      headers: { accept: '*/*', 'user-agent': 'labstead-discovery', connection: 'close' },
    };
    const heard = (answer: import('node:http').IncomingMessage) => {
      const finish = () =>
        resolve({
          status: answer.statusCode ?? 0,
          headers: answer.headers,
          text: Buffer.concat(chunks).toString('utf8'),
        });
      answer.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
        size += chunk.length;
        if (size > MOST_BYTES) {
          finish();
          answer.destroy();
        }
      });
      answer.on('end', finish).on('error', () => resolve(null));
    };
    try {
      const sent = open
        ? plainRequest(url.replace(/^https:/, 'http:'), options, heard)
        : url.startsWith('https:')
          ? secureRequest(url, { ...options, rejectUnauthorized: false }, heard)
          : plainRequest(url, options, heard);
      limit.addEventListener('abort', () => resolve(null), { once: true });
      sent.on('error', () => resolve(null)).end();
    } catch {
      resolve(null);
    }
  });
}

export function knock(
  host: string,
  port: number,
  wait: number,
  signal?: AbortSignal,
): Promise<'open' | 'closed' | 'silent'> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const finish = (state: 'open' | 'closed' | 'silent') => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      socket.destroy();
      resolve(state);
    };
    const stop = () => finish('silent');
    const timer = setTimeout(stop, wait);
    signal?.addEventListener('abort', stop, { once: true });
    socket.on('connect', () => finish('open'));
    socket.on('error', (error: NodeJS.ErrnoException) => finish(error.code === 'ECONNREFUSED' ? 'closed' : 'silent'));
  });
}

export function fitsProbe(probe: NonNullable<Finds['probe']>, { status, headers, text }: Heard): boolean {
  if (probe.status ? !probe.status.includes(status) : status === 404 || status >= 500) return false;
  if (probe.header) {
    const [name = '', value] = probe.header.split(/:\s*/, 2);
    const seen = headers[name.toLowerCase()];
    if (seen === undefined || (value && !String(seen).toLowerCase().includes(value.toLowerCase()))) return false;
  }
  return probe.contains === undefined || text.includes(probe.contains);
}
