import type { Json } from './json.ts';
import type { Draft, Item, Kind } from './kind.ts';
import type { GitAuthor, GitCommit, GitFile, GitWrite, GitWritten } from './plugin.ts';

export interface Signal {
  readonly aborted: boolean;
  readonly reason: unknown;
  throwIfAborted(): void;
  addEventListener(type: 'abort', run: () => void): void;
  removeEventListener(type: 'abort', run: () => void): void;
}
export type Query = Record<string, string | number | boolean | undefined | (string | number)[]>;
export interface RequestOptions {
  method?: string;
  query?: Query;
  headers?: Record<string, string>;
  json?: unknown;
  form?: Record<string, string | number | boolean>;
  files?: Record<string, { name: string; type?: string; data: string | Uint8Array }>;
  body?: string | Uint8Array;
  timeout?: string;
  redirect?: 'follow' | 'manual';
  ok?: number[];
  signal?: Signal;
}
export interface Answer {
  status: number;
  ok: boolean;
  url: string;
  headers: Record<string, string>;
  json<T = Json>(): Promise<T>;
  text(): Promise<string>;
  bytes(): Promise<Uint8Array>;
  lines(): AsyncIterable<string>;
  chunks(): AsyncIterable<Uint8Array>;
}
export interface Pipe extends AsyncIterable<Uint8Array> {
  send(data: string | Uint8Array): Promise<void>;
  end(): Promise<void>;
  close(): void;
}
export interface TcpPipe extends Pipe {
  secure(): Promise<void>;
}
export interface Socket extends AsyncIterable<string | Uint8Array> {
  send(data: string | Uint8Array): Promise<void>;
  close(): void;
}
export interface ServerEvent {
  event: string;
  data: string;
  id?: string;
}
export interface RunOptions {
  input?: string | Uint8Array;
  timeout?: string;
  root?: boolean;
  env?: Record<string, string>;
  signal?: Signal;
}
export interface RunResult {
  code: number;
  out: string;
  err: string;
}
export type RunChunk = { out: string } | { err: string } | { code: number };
export interface LogLine {
  time?: number;
  text: string;
  level?: 'error' | 'warn' | 'info' | 'debug';
  from?: string;
}
export interface RepoSeen {
  branch: string;
  empty: boolean;
  commit: string | null;
}
export interface RepoServer {
  address: string;
  user?: string;
  password?: string;
}
export interface RepoAt {
  repo: string;
  server?: RepoServer;
}
export interface RepoCommits extends RepoAt {
  ref?: string;
  path?: string;
  since?: number;
  limit?: number;
}
export interface RepoCommit extends RepoAt {
  branch: string;
  from?: string;
  message: string;
  files: GitWrite[];
  author: GitAuthor;
}
export interface YamlEdit {
  path: (string | number | Record<string, string>)[];
  value?: Json;
  remove?: boolean;
}

export interface HashOptions {
  key?: string | Uint8Array;
  as?: 'hex' | 'base64';
  salt?: Uint8Array;
  rounds?: number;
}

export interface Lab<
  Config = Record<string, string>,
  Secrets extends string = string,
  Settings = Record<string, Json>,
> {
  readonly connection: { id: string; name: string; app?: string; machine?: string };
  readonly config: Config;
  readonly settings: Settings;
  readonly signal: Signal;
  readonly inbox: string;

  secret(name: Secrets): string;
  secretSize(name: Secrets): Promise<number>;

  get<T = any>(path: string, options?: RequestOptions): Promise<T>;
  post<T = any>(path: string, json?: unknown, options?: RequestOptions): Promise<T>;
  put<T = any>(path: string, json?: unknown, options?: RequestOptions): Promise<T>;
  patch<T = any>(path: string, json?: unknown, options?: RequestOptions): Promise<T>;
  delete<T = any>(path: string, options?: RequestOptions): Promise<T>;
  fetch(path: string, options?: RequestOptions): Promise<Answer>;
  events(path: string, options?: RequestOptions): AsyncIterable<ServerEvent>;
  socket(path: string, options?: { protocols?: string[]; headers?: Record<string, string> }): Promise<Socket>;
  upgrade(path: string, options?: RequestOptions): Promise<Pipe>;

  tcp(address: string, options?: { tls?: boolean; timeout?: string }): Promise<TcpPipe>;
  udp(
    address: string,
    message: string | Uint8Array,
    options?: { timeout?: string; replies?: number },
  ): Promise<Uint8Array[]>;
  snmp: {
    get(oids: string[]): Promise<Record<string, string | number | null>>;
    walk(oid: string): Promise<Record<string, string | number | null>>;
  };
  mqtt: {
    subscribe(topics: string[]): AsyncIterable<{ topic: string; text: string; retained: boolean }>;
    publish(topic: string, message: unknown, options?: { retain?: boolean }): Promise<void>;
  };
  ssh: {
    run(command: string, options?: RunOptions): Promise<RunResult>;
    stream(command: string, options?: RunOptions): AsyncIterable<RunChunk>;
    shell(options?: { cols?: number; rows?: number; command?: string }): Promise<Shell>;
    read(path: string): Promise<Uint8Array>;
    write(path: string, data: string | Uint8Array): Promise<void>;
  };

  run(target: string, command: string, options?: RunOptions): Promise<RunResult>;
  stream(target: string, command: string, options?: RunOptions): AsyncIterable<RunChunk>;
  read(target: string, path: string): Promise<Uint8Array>;
  write(target: string, path: string, data: string | Uint8Array): Promise<void>;
  act(action: string, target: string, input?: Record<string, Json>): Promise<Json>;

  items<K extends Kind>(kind: K, filter?: { can?: Ability; app?: string; machine?: string }): Promise<Item<K>[]>;
  publish(items: Record<string, unknown>): void;
  refresh(collector?: string): void;

  keep: {
    get<T = Json>(key: string): Promise<T | undefined>;
    set(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<void>;
  };
  step(text: string, done?: number): void;
  note(text: string): void;
  print(text: string, level?: 'warn' | 'error'): void;
  log(...parts: unknown[]): void;
  sleep(time: string | number): Promise<void>;

  git: {
    tree(repo: string, options?: { ref?: string; path?: string }): Promise<{ path: string; size: number }[]>;
    read(repo: string, path: string, ref?: string): Promise<string>;
  };
  repo: {
    look(args: RepoAt & { fresh?: boolean }): Promise<RepoSeen | null>;
    writes(args: RepoAt): Promise<boolean>;
    tree(args: RepoAt & { ref?: string; path?: string }): Promise<GitFile[]>;
    read(args: RepoAt & { path: string; ref?: string }): Promise<string>;
    commits(args: RepoCommits): Promise<GitCommit[]>;
    diff(args: RepoAt & { commit: string }): Promise<string>;
    commit(args: RepoCommit): Promise<GitWritten>;
  };
  yaml: {
    parse<T = any>(text: string, options?: { all?: boolean }): Promise<T>;
    write(value: unknown): Promise<string>;
    edit(text: string, edits: YamlEdit[]): Promise<string>;
  };
  hash(kind: 'md5' | 'sha1' | 'sha256' | 'sha512', text: string | Uint8Array, options?: HashOptions): Promise<string>;
}
export interface Shell extends Pipe {
  resize(cols: number, rows: number): Promise<void>;
}

export type Ability = 'logs' | 'terminal' | 'run' | 'files' | 'inspect' | 'beside' | 'setup' | 'updates' | 'history';
export type Collected<Provides extends Record<string, Kind>> = {
  [K in keyof Provides]?: Draft<Provides[K]>[] | Draft<Provides[K]>;
};
