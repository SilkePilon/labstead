import { JSException } from 'quickjs-wasi';
import type { WireError } from '../shared/protocol.ts';

const MEMORY = new Set(['out of memory', 'string too long']);

export const wire = (code: string, message: string, stack?: string): WireError => ({
  name: 'BoxError',
  code,
  message,
  ...(stack ? { stack } : {}),
});

export const stackOf = (error: unknown) => (error instanceof JSException ? error.stack : undefined);

export function classify(error: unknown): WireError {
  if (error instanceof JSException) {
    if (error.name === 'InternalError' && MEMORY.has(error.message)) {
      return wire('BOX_MEMORY', 'The plugin used more memory than it may', error.stack);
    }
    return wire('BOX_BROKEN', `The box failed: ${error.message}`, error.stack);
  }
  if (error instanceof RangeError) return wire('BOX_STACK', 'The plugin called itself too deeply');
  return wire('BOX_BROKEN', 'The engine of the box stopped');
}

const TOO_SLOW = 'The plugin takes too long to load';

export function describeLoad(error: unknown, overran: boolean): WireError {
  if (overran || (error instanceof JSException && error.name === 'InternalError' && error.message === 'interrupted')) {
    return wire('BOX_SLICE', TOO_SLOW, stackOf(error));
  }
  if (!(error instanceof JSException) || error.name === 'InternalError') return classify(error);
  return { name: error.name, message: error.message, code: 'BOX_LOAD', ...(error.stack ? { stack: error.stack } : {}) };
}
