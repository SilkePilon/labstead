const refuse = (name: string) => {
  const blocked = () => {
    throw new EvalError('Code from strings is switched off');
  };
  Object.defineProperty(blocked, 'name', { value: name });
  return blocked;
};

export function sealCode(): void {
  const samples = [() => {}, async () => {}, function* () {}, async function* () {}];
  for (const sample of samples) {
    const prototype = Object.getPrototypeOf(sample);
    const { name } = prototype.constructor;
    const blocked = refuse(name);
    Object.defineProperty(blocked, 'prototype', { value: prototype });
    Object.defineProperty(prototype, 'constructor', { value: blocked, writable: false, configurable: false });
    if (name === 'Function') Object.defineProperty(globalThis, 'Function', { value: blocked });
  }
  Object.defineProperty(globalThis, 'eval', { value: refuse('eval') });
  Reflect.deleteProperty(globalThis, 'SharedArrayBuffer');
}

const KEEP_OPEN = new Set<PropertyKey>(['constructor', 'toString', 'toLocaleString']);

function lock(target: object): void {
  for (const key of Reflect.ownKeys(target)) {
    const current = Object.getOwnPropertyDescriptor(target, key);
    if (!KEEP_OPEN.has(key) && current?.configurable) {
      Object.defineProperty(
        target,
        key,
        'value' in current ? { writable: false, configurable: false } : { configurable: false },
      );
    }
  }
}

export function lockBuiltIns(): void {
  const iterators = [[][Symbol.iterator](), new Map().entries(), new Set().values()].map(Object.getPrototypeOf);
  const prototypes = [Array, Map, Set, Promise, String, Number, Uint8Array, TextEncoder, TextDecoder].map(
    (type) => type.prototype,
  );
  const typedArray = Object.getPrototypeOf(Uint8Array.prototype);
  const statics = [JSON, Reflect, Object, Promise, Array];
  for (const target of [...iterators, ...prototypes, typedArray, ...statics]) lock(target);
}
