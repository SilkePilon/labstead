import { type IncomingMessage, request as open } from 'node:http';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream';
import { setTimeout as wait } from 'node:timers/promises';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import type { RequestOptions } from '@labstead/sdk';
import { HostError } from '@labstead/sdk/runtime';
import { asFault, stopReason } from '../faults.ts';
import { bare, isLocalHost, showPlace } from '../net/addresses.ts';
import { Places } from '../net/places.ts';
import { fillTemplate, fillTemplates } from '../secrets/vault.ts';
import type { Work } from '../work.ts';
import type { Route, RoutedAgent, RoutedOptions } from './agent.ts';
import type { Base } from './base.ts';
import { addQuery, type Body, buildBody, type Headers, lower } from './message.ts';

export interface Reply {
  status: number;
  headers: Headers;
  url: URL;
  body: Readable;
}
export interface Target {
  url: URL;
  route: Route;
  home: boolean;
}
type Session = Awaited<ReturnType<Work['state']['session']['get']>>;

const MOST_REDIRECTS = 10;
const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
const redirects = [301, 302, 303, 307, 308];
const passing = [429, 502, 503, 504];
const absolute = /^[a-z][a-z0-9+.-]*:\/\//i;
const portOf = (url: URL) => Number(url.port) || (url.protocol === 'https:' ? 443 : 80);

export const whereIs = ({ route }: Target) =>
  route.base?.dial ? route.base.url.hostname : showPlace(route.host, route.port);

function belongsTo(url: URL, base: Base): boolean {
  if (url.hostname !== base.url.hostname) return false;
  if (url.protocol === base.url.protocol) return portOf(url) === portOf(base.url);
  return !base.dial && url.protocol === 'https:';
}

const keepsHeaders = (from: Target, to: Target): boolean =>
  from.home === to.home &&
  from.url.hostname === to.url.hostname &&
  (from.url.origin === to.url.origin || to.url.protocol === 'https:');

export class Exchange {
  readonly #work: Work;
  #base: Promise<Base> | undefined;
  #places: Places | undefined;

  constructor(work: Work) {
    this.#work = work;
  }

  async find(path: string): Promise<Target> {
    if (typeof path !== 'string') throw new HostError('input', 'A request needs a path');
    const filled = this.#work.vault.fillUrl(path);
    if (absolute.test(filled)) {
      const text = filled.replace(/^ws/i, 'http');
      if (!/^https?:/i.test(text) || !URL.canParse(text)) throw new HostError('input', 'The address is not complete');
      return this.#aim(new URL(text));
    }
    const base = await this.#findBase();
    if (!base) throw new HostError('input', 'This connection has no address, so a path needs a full address');
    const text = `${base.url.origin}${base.url.pathname.replace(/\/$/, '')}/${filled.replace(/^\//, '')}`;
    return this.#aim(new URL(text));
  }

  async send(path: string, options: RequestOptions, signal: AbortSignal): Promise<Reply> {
    const target = await this.find(path);
    addQuery(target.url, options.query, this.#work.vault);
    try {
      return await this.#withSession(target, options, signal);
    } catch (error) {
      if (signal.aborted) {
        const reason = stopReason(signal);
        throw reason.code === 'timeout' ? new HostError('timeout', `${whereIs(target)}: no answer in time`) : reason;
      }
      throw asFault(error, whereIs(target));
    }
  }

  async headers(
    target: Target,
    own: Record<string, string> | undefined,
    session: Session | undefined,
  ): Promise<Headers> {
    const { vault, context, state } = this.#work;
    const given = Object.entries(lower(own)).map(([name, value]) => [name, vault.fillHeader(value)]);
    if (!target.home) return Object.fromEntries(given);
    const { link } = context;
    const headers: Headers = {
      ...lower(await target.route.base?.headers?.()),
      ...lower(fillTemplates(link.headers, link.fields)),
      ...basic(link.basic, link.fields),
      ...lower(session?.answer.headers),
      ...Object.fromEntries(given),
    };
    const cookies = link.cookies ? state.cookies.header(target.url) : undefined;
    if (cookies) headers.cookie = headers.cookie ? `${headers.cookie}; ${cookies}` : cookies;
    return headers;
  }

  async session(target: Target, signal: AbortSignal): Promise<Session | undefined> {
    const { context, state } = this.#work;
    const { openSession } = context.link;
    if (!openSession || context.opening || !target.home) return undefined;
    return state.session.get(openSession, signal);
  }

  address(target: Target, session: Session | undefined): URL {
    const { link } = this.#work.context;
    const url = new URL(target.url);
    if (!target.home) return url;
    for (const [name, value] of Object.entries({
      ...fillTemplates(link.query, link.fields),
      ...session?.answer.query,
    })) {
      if (!url.searchParams.has(name)) url.searchParams.set(name, value);
    }
    return url;
  }

  async #findBase(): Promise<Base | undefined> {
    const { state, context } = this.#work;
    if (context.link.via === 'none' || (context.link.via === 'http' && !context.link.address)) return undefined;
    this.#base ??= state.base();
    const base = await this.#base;
    if (base.hidden) this.#work.hide(base.hidden);
    return base;
  }

  async #aim(url: URL): Promise<Target> {
    const base = await this.#findBase().catch(() => undefined);
    const secure = url.protocol === 'https:';
    const host = bare(url.hostname);
    const port = portOf(url);
    if (base && belongsTo(url, base))
      return {
        url,
        home: true,
        route: { host, port, secure, anywhere: true, typed: this.#work.context.link.typed, base },
      };
    const { fields, reach, link } = this.#work.context;
    this.#places ??= new Places(undefined, reach, fields);
    const { named, ...place } = this.#places.find(host, port);
    const alone = !link.address && (link.via === 'http' || link.via === 'none');
    return { url, home: alone && named === true && (secure || isLocalHost(host)), route: { ...place, secure } };
  }

  async #withSession(target: Target, options: RequestOptions, signal: AbortSignal): Promise<Reply> {
    const session = await this.session(target, signal);
    const reply = await this.#withRetries(target, options, session, signal);
    if (!session || (reply.status !== 401 && reply.status !== 403)) return reply;
    if (!this.#work.state.session.refused(session)) return reply;
    reply.body.destroy();
    return this.#withRetries(target, options, await this.session(target, signal), signal);
  }

  async #withRetries(target: Target, options: RequestOptions, session: Session | undefined, signal: AbortSignal) {
    const tries = safeMethods.includes(methodOf(options)) ? 3 : 1;
    for (let round = 1; ; round++) {
      let pause = 200 * round ** 2;
      try {
        const reply = await this.#follow(target, options, session, signal);
        if (round >= tries || !passing.includes(reply.status) || options.ok?.includes(reply.status)) return reply;
        const asked = Number(reply.headers['retry-after'] ?? 0) * 1000;
        if (!(asked <= 5000)) return reply;
        pause = Math.max(pause, asked);
        reply.body.destroy();
      } catch (error) {
        if (signal.aborted || round >= tries || asFault(error, '').code !== 'connect') throw error;
      }
      await wait(pause, undefined, { signal });
    }
  }

  async #follow(
    first: Target,
    options: RequestOptions,
    session: Session | undefined,
    signal: AbortSignal,
  ): Promise<Reply> {
    let target = first;
    let method = methodOf(options);
    let headers = await this.headers(target, options.headers, session);
    let body = buildBody(options, headers, this.#work.vault);
    for (let hops = 0; ; hops++) {
      const url = this.address(target, session);
      const message = await this.#once({ ...target, url }, method, headers, body, signal);
      const status = message.statusCode ?? 0;
      if (target.home && this.#work.context.link.cookies)
        this.#work.state.cookies.keep(message.headers['set-cookie'] ?? [], url);
      const { location } = message.headers;
      if (!location || !redirects.includes(status) || options.redirect === 'manual')
        return readReply(message, url, method);
      message.resume();
      if (hops >= MOST_REDIRECTS || !URL.canParse(location, url))
        throw new HostError('answer', `${whereIs(target)} redirects in circles`);
      const next = await this.#redirected(target, new URL(location, url));
      if (status === 303 || (status < 303 && method === 'POST')) {
        if (method !== 'HEAD') method = 'GET';
        body = undefined;
        delete headers['content-type'];
      }
      headers = keepsHeaders(target, next)
        ? { ...headers, ...(await this.#freshCookies(next)) }
        : lower({ accept: headers.accept });
      target = next;
    }
  }

  async #freshCookies(target: Target): Promise<Headers> {
    const { context, state } = this.#work;
    const cookie = target.home && context.link.cookies ? state.cookies.header(target.url) : undefined;
    return cookie ? { cookie } : {};
  }

  async #redirected(from: Target, url: URL): Promise<Target> {
    try {
      if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new HostError('blocked');
      return await this.#aim(url);
    } catch {
      throw new HostError(
        'blocked',
        `${whereIs(from)} redirects to ${url.host}, which is not in the list of addresses of this plugin`,
      );
    }
  }

  #once(
    target: Target,
    method: string,
    headers: Headers,
    body: Body | undefined,
    signal: AbortSignal,
  ): Promise<IncomingMessage> {
    const { state } = this.#work;
    const agent: RoutedAgent = safeMethods.includes(method) ? state.kept : state.fresh;
    const length = body?.data.byteLength ?? (method === 'GET' || method === 'HEAD' ? undefined : 0);
    return new Promise((resolve, reject) => {
      const options: RoutedOptions = {
        agent,
        route: target.route,
        host: target.route.host,
        port: target.route.port,
        path: `${target.url.pathname}${target.url.search}`,
        method,
        setHost: false,
        signal,
        headers: {
          host: target.url.host,
          accept: 'application/json, text/plain;q=0.9, */*;q=0.8',
          'accept-encoding': 'gzip, br',
          'user-agent': 'Labstead',
          ...(body?.type ? { 'content-type': body.type } : {}),
          ...headers,
          ...(length === undefined ? {} : { 'content-length': `${length}` }),
        },
      };
      open(options).on('response', resolve).on('error', reject).end(body?.data);
    });
  }
}

export const methodOf = ({ method, json, form, files, body }: RequestOptions) =>
  method?.toUpperCase() ?? (json !== undefined || form || files || body !== undefined ? 'POST' : 'GET');

function basic(given: { user: string; password: string } | undefined, fields: Record<string, string>): Headers {
  if (!given) return {};
  const login = `${fillTemplate(given.user, fields)}:${fillTemplate(given.password, fields)}`;
  return login === ':' ? {} : { authorization: `Basic ${Buffer.from(login).toString('base64')}` };
}

const unpackers: Record<string, () => NodeJS.ReadWriteStream & Readable> = {
  gzip: createGunzip,
  'x-gzip': createGunzip,
  deflate: createInflate,
  br: createBrotliDecompress,
};

function readReply(message: IncomingMessage, url: URL, method: string): Reply {
  const status = message.statusCode ?? 0;
  const headers = lower(
    Object.fromEntries(
      Object.entries(message.headers).map(([name, value]) => [name, Array.isArray(value) ? value.join(', ') : value]),
    ),
  );
  const unpack = unpackers[headers['content-encoding']?.toLowerCase() ?? ''];
  if (!unpack || method === 'HEAD' || status === 204 || status === 304) return { status, headers, url, body: message };
  delete headers['content-length'];
  delete headers['content-encoding'];
  return { status, headers, url, body: pipeline(message, unpack(), () => {}) as unknown as Readable };
}
