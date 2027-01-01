import type { Duplex } from 'node:stream';
import type { Tls } from '../net/dial.ts';

export interface Base {
  url: URL;
  dial?: (signal: AbortSignal) => Promise<Duplex>;
  tls?: Tls;
  headers?: () => Promise<Record<string, string>>;
  hidden?: Record<string, string>;
}
