export type Slot = string | number | boolean | undefined;

export interface Raw {
  emit(op: string, a: Slot, b: Slot, c: Slot, json?: string, kinds?: string, ...parts: (Uint8Array | number)[]): string;
  owner(call: number): void;
  random(size: number): Uint8Array;
  digest(algorithm: string, encoding: string, data: Uint8Array, key?: Uint8Array): string | Uint8Array;
}

const holder = globalThis as unknown as { __raw?: Raw };

export const raw = holder.__raw as Raw;
delete holder.__raw;

const apply = Reflect.apply;

export class LimitError extends Error {
  override name = 'LimitError';
  code = 'BOX_LIMIT';
}

export function emit(op: string, a?: Slot, b?: Slot, c?: Slot, json?: string, kinds?: string, parts?: unknown[]): void {
  const args: unknown[] = [op, a, b, c, json, kinds];
  if (parts) for (let index = 0; index < parts.length; index++) args[args.length] = parts[index];
  const refusal = apply(raw.emit, undefined, args) as string;
  if (refusal) throw new LimitError(refusal);
}
