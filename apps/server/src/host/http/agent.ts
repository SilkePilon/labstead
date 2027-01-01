import { Agent, type ClientRequestArgs } from 'node:http';
import type { Duplex } from 'node:stream';
import { showPlace } from '../net/addresses.ts';
import { type Dial, openTls } from '../net/dial.ts';
import type { Place } from '../net/places.ts';
import type { Trust } from '../types.ts';
import type { Base } from './base.ts';

export interface Route extends Place {
  secure: boolean;
  base?: Base;
}
export interface RoutedOptions extends ClientRequestArgs {
  route: Route;
}
export interface AgentOptions {
  trust: Trust;
  link: string;
  dial: Dial;
  anyCertificate: boolean;
  signal: AbortSignal;
}

const IDLE_MS = 30_000;
const KEPT = 6;

export async function openRoute(route: Route, options: AgentOptions, signal: AbortSignal): Promise<Duplex> {
  if (route.base?.dial) return route.base.dial(signal);
  const raw = await options.dial(route, signal);
  if (!route.secure) return raw;
  const { trust, link, anyCertificate } = options;
  return openTls(raw, route, { trust, link, anyCertificate, ...route.base?.tls }, signal);
}

export class RoutedAgent extends Agent {
  #options: AgentOptions;

  constructor(options: AgentOptions, keepAlive: boolean) {
    super({ keepAlive, maxFreeSockets: KEPT, timeout: IDLE_MS });
    this.#options = options;
  }

  override getName(options?: ClientRequestArgs): string {
    const route = (options as RoutedOptions | undefined)?.route;
    return route
      ? `${route.secure ? 'https' : 'http'} ${showPlace(route.host, route.port)} ${route.base ? 'base' : ''}`
      : '';
  }

  override createConnection(options: ClientRequestArgs, done?: (error: Error | null, stream: Duplex) => void): null {
    const { route, signal } = options as RoutedOptions;
    const during = signal ? AbortSignal.any([signal, this.#options.signal]) : this.#options.signal;
    openRoute(route, this.#options, during).then(
      (stream) => done?.(null, stream),
      (error: Error) => done?.(error, undefined as never),
    );
    return null;
  }
}
