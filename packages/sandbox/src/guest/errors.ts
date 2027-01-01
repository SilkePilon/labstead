import type { WireError } from '../shared/protocol.ts';

const { parse, stringify } = JSON;
const NativeRangeError = RangeError;
const OVERFLOW = 'Maximum call stack size exceeded';

const MAX_TEXT = 16 * 1024;
const MAX_DETAILS = 256 * 1024;

const text = (value: unknown, fallback: string) => (typeof value === 'string' ? value.slice(0, MAX_TEXT) : fallback);

function plain(value: unknown): unknown {
  const json = stringify(value);
  return json === undefined || json.length > MAX_DETAILS ? undefined : parse(json);
}

export const isOverflow = (error: unknown) => error instanceof NativeRangeError && error.message === OVERFLOW;

export function describe(error: unknown): WireError {
  try {
    if (error === null || typeof error !== 'object') return { name: 'Error', message: text(String(error), '') };
    const { name, message, stack, code, details } = error as Partial<WireError>;
    const wire: WireError = { name: text(name, 'Error'), message: text(message, 'Unknown error') };
    if (typeof stack === 'string') wire.stack = text(stack, '');
    if (typeof code === 'string' || typeof code === 'number') wire.code = text(`${code}`, '');
    if (details !== undefined) wire.details = plain(details);
    return wire;
  } catch {
    return { name: 'Error', message: 'An error that cannot be read' };
  }
}

export function revive(wire: WireError): Error {
  const error = new Error(wire.message);
  Object.defineProperty(error, 'name', { value: wire.name, configurable: true, writable: true });
  if (wire.code !== undefined) Object.assign(error, { code: wire.code });
  if (wire.details !== undefined) Object.assign(error, { details: wire.details });
  return error;
}
