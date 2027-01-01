import type { Duplex } from 'node:stream';
import type { HostCall, Value } from '@labstead/sandbox';
import type { Json, RunChunk, RunOptions, RunResult, Via } from '@labstead/sdk';

export interface SessionAnswer {
  headers?: Record<string, string>;
  query?: Record<string, string>;
  ttl?: string;
}
export interface Link {
  id: string;
  via: Via;
  address?: string;
  typed?: boolean;
  app?: string;
  fields: Record<string, string>;
  headers?: Record<string, string>;
  query?: Record<string, string>;
  basic?: { user: string; password: string };
  cookies?: boolean;
  anyCertificate?: boolean;
  openSession?: (signal: AbortSignal) => Promise<SessionAnswer>;
}
export interface Callbacks {
  items(kind: string, filter: { can?: string; app?: string; machine?: string }): Promise<Json[]>;
  publish(items: Record<string, unknown>): void;
  refresh(collector: string | undefined): void;
  keep: {
    get(key: string): Promise<Json | undefined>;
    set(key: string, value: Json): Promise<void>;
    delete(key: string): Promise<void>;
  };
  git: {
    tree(
      repo: string,
      options: { ref?: string; path?: string },
      signal: AbortSignal,
    ): Promise<{ path: string; size: number }[]>;
    read(repo: string, path: string, ref: string | undefined, signal: AbortSignal): Promise<string>;
  };
  step(text: string, done: number | undefined): void;
  note(text: string): void;
  print(text: string, level: 'warn' | 'error' | undefined): void;
  act(action: string, target: string, input: Record<string, Json>, signal: AbortSignal): Promise<Json>;
  run(target: string, command: string, options: RunOptions, signal: AbortSignal): Promise<RunResult>;
  stream(target: string, command: string, options: RunOptions, signal: AbortSignal): AsyncIterable<RunChunk>;
  read(target: string, path: string, signal: AbortSignal): Promise<Uint8Array>;
  write(target: string, path: string, data: string | Uint8Array, signal: AbortSignal): Promise<void>;
}
export interface HostContext {
  link: Link;
  fields: Record<string, string>;
  secrets: string[];
  reach: string[];
  opening?: boolean;
  callbacks: Callbacks;
}
export type Call = Pick<HostCall, 'box' | 'name' | 'args' | 'signal'>;

export interface Seen {
  kind: 'certificate' | 'ssh';
  fingerprint: string;
  subject?: string;
  issuer?: string;
  until?: string;
}
export interface Trust {
  known(link: string, place: string): string | undefined;
  remember(link: string, place: string, seen: Seen): void;
}
export interface Host {
  call(call: Call, context: HostContext): Promise<Value>;
  open(place: { host: string; port: number }, app: string | undefined, signal: AbortSignal): Promise<Duplex>;
  closeBox(box: string): void;
  closeLink(link: string): void;
  dropCopies(link: string): Promise<void>;
  close(): void;
}
