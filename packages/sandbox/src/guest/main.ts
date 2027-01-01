import type { StreamState } from '../shared/source.ts';
import { GuestAbortController, GuestAbortSignal } from './abort.ts';
import { load, startCall } from './calls.ts';
import { resetCollector, useMark } from './codec.ts';
import { console } from './console.ts';
import { crypto, seedRandom } from './crypto.ts';
import { revive } from './errors.ts';
import { answerHost, askHost, currentCall, type HostOptions } from './host.ts';
import { endScope, enter, here, pending, readers, scopes, sources, timers } from './scope.ts';
import { lockBuiltIns, sealCode } from './seal.ts';
import { cancelSource, pullSource, receiveChunk } from './streams.ts';
import { clearTimeout, fireTimer, setTimeout } from './timers.ts';

type Deliver = (a: never, b: never, json: string, kinds: string, parts: unknown[]) => unknown;

const provide = (name: string, value: unknown) =>
  Object.defineProperty(globalThis, name, { value, writable: true, configurable: true, enumerable: false });

provide('console', console);
provide('crypto', crypto);
provide('setTimeout', setTimeout);
provide('clearTimeout', clearTimeout);
provide('AbortController', GuestAbortController);
provide('AbortSignal', GuestAbortSignal);
Object.defineProperty(globalThis, '__host', {
  value: (name: string, args?: unknown[], options?: HostOptions) => askHost(here(), name, args, options),
});
Object.defineProperty(globalThis, '__call', { value: currentCall });
sealCode();
lockBuiltIns();

const deliver: Record<string, Deliver> = {
  __proto__: null as never,
  start: (mark: string) => {
    useMark(mark);
    seedRandom();
  },
  load: (namespace: { default?: unknown }) => load(namespace),
  call: (id: number, path: string, json, kinds, parts) => startCall(id, path, json, kinds, parts),
  end: (id: number, _b, json) => {
    const scope = scopes.get(id);
    enter(scope);
    if (scope) endScope(scope, revive(JSON.parse(json)));
  },
  answer: (id: number, ok: boolean, json, kinds, parts) => {
    enter(pending.get(id)?.scope);
    answerHost(id, ok, json, kinds, parts);
  },
  timer: (id: number) => {
    enter(timers.get(id)?.scope);
    fireTimer(id);
  },
  pull: (id: number) => {
    enter(sources.get(id)?.scope);
    pullSource(id);
  },
  cancel: (id: number) => {
    enter(sources.get(id)?.scope);
    cancelSource(id);
  },
  chunk: (id: number, state: StreamState, json, kinds, parts) => {
    enter(readers.get(id)?.scope);
    receiveChunk(id, state, json, kinds, parts);
  },
};

export function receive(op: string, a: unknown, b: unknown, json: string, kinds: string, ...parts: unknown[]): unknown {
  resetCollector();
  return deliver[op]!(a as never, b as never, json, kinds, parts);
}
