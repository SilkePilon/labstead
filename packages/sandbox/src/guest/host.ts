import { decodeParts } from './codec.ts';
import { revive } from './errors.ts';
import { emit } from './raw.ts';
import { here, pending, type Scope } from './scope.ts';
import { readStream, sendValue } from './streams.ts';

export interface HostOptions {
  signal?: AbortSignal;
}

const MAX_NAME = 200;
let last = 0;

export function askHost(scope: Scope, name: string, args: unknown[] = [], options: HostOptions = {}): Promise<unknown> {
  return new Promise((resolve, reject) => {
    if (scope.ended) throw scope.ended;
    if (typeof name !== 'string' || name.length > MAX_NAME) throw new TypeError('A host function has a short name');
    if (!Array.isArray(args)) throw new TypeError('The arguments of a host function are a list');
    const { signal } = options;
    signal?.throwIfAborted();
    const id = ++last;
    sendValue(scope, args, 'host', id, scope.id, name);
    pending.set(id, { scope, resolve, reject });
    scope.hosts.add(id);
    signal?.addEventListener('abort', () => dropHost(id, signal.reason), { once: true });
  });
}

function takePending(id: number) {
  const waiting = pending.get(id);
  pending.delete(id);
  waiting?.scope.hosts.delete(id);
  return waiting;
}

function dropHost(id: number, reason: unknown): void {
  const waiting = takePending(id);
  if (!waiting) return;
  emit('drop', id);
  waiting.reject(reason);
}

export function answerHost(id: number, ok: boolean, json: string, kinds: string, parts: unknown[]): void {
  const waiting = takePending(id);
  if (!waiting) return;
  const { scope } = waiting;
  try {
    const value = decodeParts(json, kinds, parts, (stream) => readStream(scope, stream));
    if (ok) waiting.resolve(value);
    else waiting.reject(revive(value as never));
  } catch (error) {
    waiting.reject(error);
  }
}

export function currentCall() {
  const scope = here();
  return {
    signal: scope.controller.signal,
    host: (name: string, args?: unknown[], options?: HostOptions) => askHost(scope, name, args, options),
  };
}
