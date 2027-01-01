import type { Json } from '../json.ts';
import type { Lab, RequestOptions, RunOptions, Signal } from '../lab.ts';
import { createAnswer, type RawAnswer } from './answer.ts';
import { box } from './box.ts';
import { restoreError } from './errors.ts';
import { Incoming, type Opened } from './incoming.ts';
import { openPipe, openShell, openSocket, openTcp } from './pipes.ts';
import { markSecret } from './secret.ts';
import { milliseconds } from './time.ts';

export interface Start {
  connection: Lab['connection'];
  config?: Record<string, string>;
  settings?: Record<string, Json>;
  inbox?: string;
}

function split<Options extends { signal?: Signal }>(options: Options = {} as Options) {
  const { signal, ...rest } = options;
  return { signal, rest };
}

export function createLab(start: Start): Lab {
  const { signal, host } = box.__call();
  const ask = async <T>(name: string, args: unknown[], during?: Signal): Promise<T> => {
    try {
      return (await host(name, args, { signal: during })) as T;
    } catch (error) {
      throw restoreError(error);
    }
  };
  const tell = (name: string, ...args: unknown[]) => {
    host(name, args).catch((error) => {
      if (!signal.aborted) box.console.error(error);
    });
  };
  const listen = <T>(name: string, args: unknown[], during?: Signal) =>
    new Incoming<T>((closing) => host(name, args, { signal: closing }) as Promise<Opened<T>>, during);

  const request = <T>(path: string, options?: RequestOptions) => {
    const { signal: during, rest } = split(options);
    return ask<T>('http.json', [path, rest], during);
  };
  const withBody =
    (method: string) =>
    <T>(path: string, json?: unknown, options?: RequestOptions) =>
      request<T>(path, { ...options, method, ...(json === undefined ? {} : { json }) });

  return {
    connection: start.connection,
    config: start.config ?? {},
    settings: start.settings ?? {},
    signal,
    inbox: start.inbox ?? '',
    secret: markSecret,
    secretSize: (name) => ask('secretSize', [name]),

    get: request,
    post: withBody('POST'),
    put: withBody('PUT'),
    patch: withBody('PATCH'),
    delete: (path, options) => request(path, { ...options, method: 'DELETE' }),
    fetch: async (path, options) => {
      const { signal: during, rest } = split(options);
      return createAnswer(await ask<RawAnswer>('http.fetch', [path, rest], during), during);
    },
    events: (path, options) => {
      const { signal: during, rest } = split(options);
      return listen('http.events', [path, rest], during);
    },
    socket: (path, options = {}) => openSocket(host, 'http.socket', [path, options]),
    upgrade: (path, options) => {
      const { signal: during, rest } = split(options);
      return openPipe(host, 'http.upgrade', [path, rest], during);
    },

    tcp: (address, options = {}) => openTcp(host, [address, options]),
    udp: (address, message, options = {}) => ask('udp', [address, message, options]),
    snmp: {
      get: (oids) => ask('snmp.get', [oids]),
      walk: (oid) => ask('snmp.walk', [oid]),
    },
    mqtt: {
      subscribe: (topics) => listen('mqtt.subscribe', [topics]),
      publish: (topic, message, options = {}) => ask('mqtt.publish', [topic, message, options]),
    },
    ssh: {
      run: (command, options) => {
        const { signal: during, rest } = split<RunOptions>(options);
        return ask('ssh.run', [command, rest], during);
      },
      stream: (command, options) => {
        const { signal: during, rest } = split<RunOptions>(options);
        return listen('ssh.stream', [command, rest], during);
      },
      shell: (options = {}) => openShell(host, 'ssh.shell', [options]),
      read: (path) => ask('ssh.read', [path]),
      write: (path, data) => ask('ssh.write', [path, data]),
    },

    run: (target, command, options) => {
      const { signal: during, rest } = split<RunOptions>(options);
      return ask('run', [target, command, rest], during);
    },
    stream: (target, command, options) => {
      const { signal: during, rest } = split<RunOptions>(options);
      return listen('stream', [target, command, rest], during);
    },
    read: (target, path) => ask('read', [target, path]),
    write: (target, path, data) => ask('write', [target, path, data]),
    act: (action, target, input = {}) => ask('act', [action, target, input]),

    items: (kind, filter = {}) => ask('items', [kind.id, filter]),
    publish: (items) => tell('publish', items),
    refresh: (collector) => tell('refresh', collector),

    keep: {
      get: async <T>(key: string) => (await ask<T | null>('keep.get', [key])) ?? undefined,
      set: (key, value) => ask('keep.set', [key, value]),
      delete: (key) => ask('keep.delete', [key]),
    },
    step: (text, done) => tell('step', text, done),
    note: (text) => tell('note', text),
    print: (text, level) => tell('print', text, level),
    log: (...parts) => box.console.log(...parts),
    sleep: (time) =>
      new Promise((resolve, reject) => {
        signal.throwIfAborted();
        const timer = box.setTimeout(resolve, milliseconds(time));
        signal.addEventListener('abort', () => {
          box.clearTimeout(timer);
          reject(signal.reason);
        });
      }),

    git: {
      tree: (repo, options = {}) => ask('git.tree', [repo, options]),
      read: (repo, path, ref) => ask('git.read', ref === undefined ? [repo, path] : [repo, path, ref]),
    },
    repo: {
      look: (args) => ask('repo.look', [args]),
      writes: (args) => ask('repo.writes', [args]),
      tree: (args) => ask('repo.tree', [args]),
      read: (args) => ask('repo.read', [args]),
      commits: (args) => ask('repo.commits', [args]),
      diff: (args) => ask('repo.diff', [args]),
      commit: (args) => ask('repo.commit', [args]),
    },
    yaml: {
      parse: (text, options = {}) => ask('yaml.parse', [text, options]),
      write: (value) => ask('yaml.write', [value]),
      edit: (text, edits) => ask('yaml.edit', [text, edits]),
    },
    hash: (kind, text, options = {}) => ask('hash', [kind, text, options]),
  };
}
