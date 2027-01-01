import { Reader } from '../shared/reader.ts';
import { Source } from '../shared/source.ts';
import { decodeParts, encode } from './codec.ts';
import { describe, revive } from './errors.ts';
import { emit } from './raw.ts';
import { readers, type Scope, settleScope, sources } from './scope.ts';
import { startTimer } from './timers.ts';

let last = 0;

export function sendValue(
  scope: Scope,
  value: unknown,
  op: string,
  a: string | number,
  b: string | number,
  c?: string,
): void {
  const message = encode(value, (iterable) => publish(scope, iterable));
  emit(op, a, b, c, message.json, message.kinds, message.parts);
}

function publish(scope: Scope, iterable: AsyncIterable<unknown>): number {
  if (scope.ended) throw scope.ended;
  const id = ++last;
  const source = new Source(
    iterable,
    (state, content) => {
      try {
        sendValue(scope, state === 'failed' ? describe(content) : content, 'chunk', id, state);
      } catch (error) {
        source.cancel();
        sendValue(scope, describe(error), 'chunk', id, 'failed');
        state = 'failed';
      }
      if (state !== 'more') closeSource(id);
    },
    (flush) => startTimer(scope, flush, 0),
  );
  sources.set(id, { scope, source });
  scope.sources.set(id, source);
  return id;
}

function closeSource(id: number): void {
  const entry = sources.get(id);
  if (!entry) return;
  sources.delete(id);
  entry.scope.sources.delete(id);
  settleScope(entry.scope);
}

export function pullSource(id: number): void {
  sources.get(id)?.source.pull();
}

export function cancelSource(id: number): void {
  const entry = sources.get(id);
  entry?.source.cancel();
  closeSource(id);
}

export function readStream(scope: Scope, id: number): Reader {
  const reader = new Reader({
    pull: () => emit('pull', id),
    cancel: () => emit('cancel', id),
    closed: () => {
      readers.delete(id);
      scope.readers.delete(id);
    },
  });
  readers.set(id, { scope, reader });
  scope.readers.set(id, reader);
  return reader;
}

export function receiveChunk(
  id: number,
  state: 'more' | 'done' | 'failed',
  json: string,
  kinds: string,
  parts: unknown[],
) {
  const entry = readers.get(id);
  if (!entry) return;
  try {
    const content = decodeParts(json, kinds, parts, (stream) => readStream(entry.scope, stream));
    entry.reader.receive(state, state === 'failed' ? revive(content as never) : content);
  } catch (error) {
    entry.reader.fail(error);
  }
}
