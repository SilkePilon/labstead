import type { Reader } from '../shared/reader.ts';
import type { Source } from '../shared/source.ts';
import { GuestAbortController } from './abort.ts';
import { emit, raw } from './raw.ts';

interface Pending {
  scope: Scope;
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

export interface Scope {
  id: number;
  ended: Error | undefined;
  returned: boolean;
  controller: AbortController;
  hosts: Set<number>;
  timers: Set<number>;
  readers: Map<number, Reader>;
  sources: Map<number, Source>;
}

export const scopes = new Map<number, Scope>();
export const pending = new Map<number, Pending>();
export const timers = new Map<number, { scope: Scope; run(): void }>();
export const readers = new Map<number, { scope: Scope; reader: Reader }>();
export const sources = new Map<number, { scope: Scope; source: Source }>();

let current: Scope | undefined;

export class EndedError extends Error {
  override name = 'AbortError';
  code = 'BOX_ENDED';
}

export function enter(scope: Scope | undefined): void {
  current = scope;
  raw.owner(scope?.id ?? 0);
}

export function here(): Scope {
  if (!current) throw new EndedError('This only works inside a call');
  return current;
}

export function openScope(id: number): Scope {
  const scope: Scope = {
    id,
    ended: undefined,
    returned: false,
    controller: new GuestAbortController(),
    hosts: new Set(),
    timers: new Set(),
    readers: new Map(),
    sources: new Map(),
  };
  scopes.set(id, scope);
  return scope;
}

export function endScope(scope: Scope, reason: Error): void {
  if (scope.ended) return;
  scope.ended = reason;
  scopes.delete(scope.id);
  for (const id of scope.timers) {
    timers.delete(id);
    emit('untimer', id);
  }
  for (const id of scope.hosts) {
    const waiting = pending.get(id);
    pending.delete(id);
    emit('drop', id);
    waiting?.reject(reason);
  }
  for (const reader of [...scope.readers.values()]) reader.fail(reason);
  for (const [id, source] of scope.sources) {
    sources.delete(id);
    source.cancel();
  }
  scope.controller.abort(reason);
}

export function settleScope(scope: Scope): void {
  if (scope.returned && scope.sources.size === 0) endScope(scope, new EndedError('The call has ended'));
}
