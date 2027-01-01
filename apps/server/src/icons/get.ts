import { lookup } from 'node:dns/promises';
import { Agent, type ClientRequestArgs, type IncomingMessage, request as plain } from 'node:http';
import { request as secure } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import type { Duplex } from 'node:stream';
import { connect as secureOver } from 'node:tls';
import { brotliDecompressSync, constants, gunzipSync, inflateSync } from 'node:zlib';
import { isPrivate } from '../checks/target.ts';
import { product } from '../product.ts';

const MOST_HOPS = 5;
const WAIT = 5000;
const agent = `${product.name}/${product.version}`;

export interface Got {
  url: URL;
  status: number;
  type: string;
  body: Buffer;
}
export interface Wish {
  most: number;
  accept: string;
  cut?: boolean;
  signal: AbortSignal;
  own(url: URL): boolean;
  tunnel?: Tunnel | undefined;
}
export interface Tunnel {
  host: string;
  open: Open;
}
export type Open = (place: { host: string; port: number }, signal: AbortSignal) => Promise<Duplex>;
export type Get = (url: URL, wish: Wish) => Promise<Got | null>;
export interface GetOptions {
  offline: boolean;
  wait?: number;
  find?: (host: string) => Promise<string>;
}

const firstAddress = async (host: string) => (isIP(host) ? host : (await lookup(host)).address);
const isMetadata = (address: string) => /^(::ffff:)?169\.254\./i.test(address) || /^fd00:ec2::254$/i.test(address);

export const portOf = (url: URL) => Number(url.port) || (url.protocol === 'https:' ? 443 : 80);

class Through extends Agent {
  #socket: Duplex;

  constructor(socket: Duplex) {
    super({ keepAlive: false });
    this.#socket = socket;
  }

  override createConnection(): Duplex {
    return this.#socket;
  }
}

const send = (request: typeof plain, url: URL, options: ClientRequestArgs & { rejectUnauthorized?: boolean }) =>
  new Promise<IncomingMessage | null>((resolve) => {
    request(url, { agent: false, ...options }, resolve)
      .on('error', () => resolve(null))
      .end();
  });

function unpack(body: Buffer, how: string, most: number): Buffer | null {
  const options = { maxOutputLength: most, finishFlush: constants.Z_SYNC_FLUSH };
  try {
    if (!how || how === 'identity') return body;
    if (how === 'gzip') return gunzipSync(body, options);
    if (how === 'deflate') return inflateSync(body, options);
    return how === 'br' ? brotliDecompressSync(body, { maxOutputLength: most }) : null;
  } catch {
    return null;
  }
}

function readBody(answer: IncomingMessage, { most, cut }: Wish): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const parts: Buffer[] = [];
    let size = 0;
    const end = (body: Buffer | null) => {
      resolve(body);
      answer.destroy();
    };
    if (!cut && Number(answer.headers['content-length']) > most) return end(null);
    answer.on('data', (part: Buffer) => {
      parts.push(part);
      size += part.length;
      if (size > most) end(cut ? Buffer.concat(parts).subarray(0, most) : null);
    });
    answer.on('end', () => end(Buffer.concat(parts)));
    answer.on('error', () => resolve(null)).on('close', () => resolve(null));
  });
}

export const createGet = ({ offline, wait = WAIT, find = firstAddress }: GetOptions): Get => {
  const headers = (accept: string) => ({ accept, 'user-agent': agent, 'accept-encoding': 'identity' });
  const through = async (url: URL, { accept }: Wish, open: Open, within: AbortSignal) => {
    const isSecure = url.protocol === 'https:';
    const raw = await open({ host: url.hostname, port: portOf(url) }, within);
    const socket = isSecure ? secureOver({ socket: raw, servername: url.hostname, rejectUnauthorized: false }) : raw;
    for (const one of [raw, socket]) one.on('error', () => one.destroy());
    return send(plain, url, {
      agent: new Through(socket),
      defaultPort: isSecure ? 443 : 80,
      protocol: 'http:',
      signal: within,
      headers: headers(accept),
    });
  };
  const ask = async (url: URL, wish: Wish, within: AbortSignal): Promise<IncomingMessage | null> => {
    const { accept, signal, tunnel } = wish;
    if (tunnel?.host === url.hostname) return through(url, wish, tunnel.open, within);
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const address = await find(host).catch(() => null);
    if (!address || within.aborted || signal.aborted || isMetadata(address)) return null;
    const inside = isPrivate(address);
    if (offline && !inside) return null;
    const pinned: LookupFunction = (_, options, done) => {
      const family = isIP(address);
      if (options.all) done(null, [{ address, family }]);
      else done(null, address, family);
    };
    const options = { lookup: pinned, rejectUnauthorized: !inside, signal: within, headers: headers(accept) };
    return send(url.protocol === 'https:' ? secure : plain, url, options);
  };
  return async (start, wish) => {
    let url = start;
    const within = AbortSignal.any([wish.signal, AbortSignal.timeout(wait)]);
    for (let hop = 0; hop <= MOST_HOPS; hop++) {
      const answer = await ask(url, wish, within).catch(() => null);
      if (!answer) return null;
      const { statusCode: status = 0, headers } = answer;
      if (status >= 300 && status < 400 && headers.location) {
        answer.on('error', () => {}).destroy();
        if (!URL.canParse(headers.location, url)) return null;
        const next = new URL(headers.location, url);
        if (!/^https?:$/.test(next.protocol) || !wish.own(next)) return null;
        url = next;
        continue;
      }
      const raw = await readBody(answer, wish);
      const body = raw && unpack(raw, String(headers['content-encoding'] ?? '').toLowerCase(), wish.most * 4);
      return body && { url, status, type: String(headers['content-type'] ?? ''), body };
    }
    return null;
  };
};
