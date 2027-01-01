import { decodeParts } from './codec.ts';
import { describe, isOverflow } from './errors.ts';
import { emit } from './raw.ts';
import { EndedError, endScope, enter, openScope, type Scope, settleScope } from './scope.ts';
import { readStream, sendValue } from './streams.ts';

const { parse, stringify } = JSON;
const { hasOwn } = Object;
const { apply } = Reflect;
let root: unknown;

export class PathError extends TypeError {
  override name = 'PathError';
  code = 'BOX_NO_FUNCTION';
}

export function load(namespace: { default?: unknown }): string {
  root = namespace.default;
  if (root === null || typeof root !== 'object') throw new TypeError('The default export must be an object');
  return stringify(root, (_key, value) => (typeof value === 'function' ? { $function: true } : value));
}

function resolve(path: string[]): { holder: unknown; run: (...args: unknown[]) => unknown } {
  let holder: unknown;
  let value = root;
  for (const key of path) {
    if (value === null || typeof value !== 'object' || !hasOwn(value, key)) break;
    holder = value;
    value = (value as Record<string, unknown>)[key];
    if (typeof value === 'function' && key === path[path.length - 1]) return { holder, run: value as never };
  }
  throw new PathError(`There is no function at ${path.join('.')}`);
}

function finish(scope: Scope, value: unknown): void {
  if (scope.ended) return;
  sendValue(scope, value, 'result', scope.id, 'ok');
  scope.returned = true;
  settleScope(scope);
}

function fail(scope: Scope, error: unknown): void {
  if (scope.ended) return;
  const wire = describe(error);
  if (isOverflow(error)) {
    emit('overflow', wire.stack);
    return;
  }
  sendValue(scope, wire, 'result', scope.id, 'failed');
  endScope(scope, new EndedError('The call has ended'));
}

export async function startCall(
  id: number,
  path: string,
  json: string,
  kinds: string,
  parts: unknown[],
): Promise<void> {
  const scope = openScope(id);
  enter(scope);
  try {
    const args = decodeParts(json, kinds, parts, (stream) => readStream(scope, stream)) as unknown[];
    const target = resolve(parse(path));
    finish(scope, await apply(target.run, target.holder, args));
  } catch (error) {
    fail(scope, error);
  }
}
